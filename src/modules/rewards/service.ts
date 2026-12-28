import { randomInt } from "node:crypto";
import type { PointsHistory, RewardClaim, WeeklyWinner } from "@prisma/client";
import { DateTime } from "luxon";
import { db, isUniqueViolation, mutex, withLock, type Tx } from "../../database/client.js";
import { audit } from "../../services/audit.js";
import { getSettings, type Settings } from "../../services/settings.js";
import { UserError } from "../../utils/errors.js";
import { weekKey } from "../../utils/time.js";

export const KINDS = {
  feedback: "Feedback constructivo",
  spamReport: "Reporte válido de spam",
  helpNewMember: "Ayuda a un nuevo miembro",
  review: "Revisión comunitaria",
  evidence: "Actividad comunitaria con evidencia",
  consistency: "Consistencia semanal",
} as const;
export type Kind = keyof typeof KINDS;
/** Tipos que un miembro puede registrar; el resto los genera el sistema. */
export const SUBMITTABLE = ["feedback", "helpNewMember", "review", "evidence"] as const;

export async function submitContribution(guildId: string, userId: string, kind: Kind, note: string, now = new Date()): Promise<PointsHistory> {
  const settings = await getSettings(guildId);
  if (!settings.modules.rewards) throw new UserError("Las recompensas están desactivadas.");
  if (!(SUBMITTABLE as readonly string[]).includes(kind)) throw new UserError("Ese tipo no se puede registrar manualmente.");
  const pending = await db.pointsHistory.count({ where: { guildId, userId, status: "PENDING" } });
  if (pending >= 5) throw new UserError("Ya tienes 5 contribuciones esperando revisión.");
  return db.pointsHistory.create({
    data: { guildId, userId, kind, amount: settings.rewards[kind], status: "PENDING", note, weekKey: weekKey(now, settings.timezone), createdAt: now },
  });
}

export async function reviewContribution(guildId: string, id: number, reviewerId: string, approve: boolean): Promise<PointsHistory> {
  const entry = await db.pointsHistory.findFirst({ where: { id, guildId } });
  if (!entry) throw new UserError("No existe esa contribución.");
  if (entry.userId === reviewerId) throw new UserError("No puedes validar tu propia contribución.");
  const result = await db.pointsHistory.updateMany({
    where: { id, guildId, status: "PENDING" },
    data: { status: approve ? "APPROVED" : "REJECTED", reviewerId, reviewedAt: new Date() },
  });
  if (!result.count) throw new UserError("Esa contribución ya fue revisada.");
  await audit({ guildId, actorId: reviewerId, action: approve ? "Puntos validados" : "Puntos rechazados", resource: `points:${id}`, channel: "logs-staff" });
  return db.pointsHistory.findUniqueOrThrow({ where: { id } });
}

/** Movimiento automático; `sourceKey` impide sumarlo dos veces. */
export async function awardPoints(input: { guildId: string; userId: string; kind: Kind; sourceKey: string; note?: string; now?: Date; amount?: number; weekKey?: string }, tx: Tx = db): Promise<boolean> {
  const settings = await getSettings(input.guildId);
  const result = await tx.pointsHistory.createMany({
    data: [{
      guildId: input.guildId,
      userId: input.userId,
      kind: input.kind,
      amount: input.amount ?? settings.rewards[input.kind],
      sourceKey: input.sourceKey,
      note: input.note,
      weekKey: input.weekKey ?? weekKey(input.now ?? new Date(), settings.timezone),
    }],
    skipDuplicates: true,
  });
  return result.count > 0;
}

/** Corrige con un movimiento compensatorio; nunca borra. */
export async function reverseEntry(guildId: string, id: number, actorId: string, note: string): Promise<void> {
  const entry = await db.pointsHistory.findFirst({ where: { id, guildId, status: "APPROVED" } });
  if (!entry || entry.reversalOfId) throw new UserError("Solo se pueden revertir movimientos aprobados que no sean reversiones.");
  try {
    await db.pointsHistory.create({
      data: { guildId, userId: entry.userId, kind: entry.kind, amount: -entry.amount, weekKey: entry.weekKey, reversalOfId: id, reviewerId: actorId, note },
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new UserError("Ese movimiento ya se revirtió.");
    throw error;
  }
  await audit({ guildId, actorId, action: "Puntos revertidos", resource: `points:${id}`, context: { motivo: note }, channel: "logs-staff" });
}

export async function ranking(guildId: string, week: string, limit = 10, tx: Tx = db): Promise<{ userId: string; points: number }[]> {
  const grouped = await tx.pointsHistory.groupBy({ by: ["userId"], where: { guildId, weekKey: week, status: "APPROVED" }, _sum: { amount: true } });
  return grouped
    .map((g) => ({ userId: g.userId, points: g._sum.amount ?? 0 }))
    .filter((g) => g.points > 0)
    .sort((a, b) => b.points - a.points || a.userId.localeCompare(b.userId))
    .slice(0, limit);
}

async function addConsistency(tx: Tx, guildId: string, week: string, settings: Settings): Promise<void> {
  if (!settings.rewards.consistency) return;
  const entries = await tx.pointsHistory.findMany({ where: { guildId, weekKey: week, status: "APPROVED", amount: { gt: 0 }, kind: { not: "consistency" } } });
  const days = new Map<string, Set<string>>();
  for (const e of entries) {
    const day = DateTime.fromJSDate(e.createdAt, { zone: settings.timezone }).toISODate()!;
    days.set(e.userId, (days.get(e.userId) ?? new Set()).add(day));
  }
  for (const [userId, set] of days) {
    if (set.size >= settings.rewards.consistencyDays) {
      await awardPoints({ guildId, userId, kind: "consistency", sourceKey: `consistency:${week}:${userId}`, weekKey: week }, tx);
    }
  }
}

async function createWinner(tx: Tx, guildId: string, week: string, attempt: number, userId: string, points: number, tied: string[], hours: number, now: Date) {
  const winner = await tx.weeklyWinner.create({ data: { guildId, weekKey: week, attempt, userId, points, tiedIds: tied } });
  const reward = await tx.reward.upsert({
    where: { guildId_key: { guildId, key: "weekly-promo" } },
    create: { guildId, key: "weekly-promo", description: "Promoción especial semanal (sujeta a aprobación)" },
    update: {},
  });
  const claim = await tx.rewardClaim.create({
    data: { guildId, rewardId: reward.id, winnerId: winner.id, userId, expiresAt: new Date(now.getTime() + hours * 3600_000) },
  });
  return { winner, claim };
}

export interface WeekResult {
  alreadyClosed: boolean;
  winner?: WeeklyWinner;
  claim?: RewardClaim;
}

/** Cierre idempotente: repetirlo para la misma semana no crea otro premio. */
export async function closeWeek(guildId: string, week: string, now = new Date(), pick: (n: number) => number = randomInt): Promise<WeekResult> {
  const settings = await getSettings(guildId);
  if (!settings.modules.rewards) return { alreadyClosed: true };
  const result = await withLock(`week:${guildId}`, async (tx): Promise<WeekResult> => {
    const done = await tx.auditLog.findFirst({ where: { guildId, action: "Semana cerrada", resource: `week:${week}` } });
    if (done) return { alreadyClosed: true };
    await addConsistency(tx, guildId, week, settings);
    const table = await ranking(guildId, week, 1000, tx);
    await tx.weeklyRanking.createMany({ data: table.map((r, index) => ({ guildId, weekKey: week, userId: r.userId, points: r.points, position: index + 1 })), skipDuplicates: true });
    await tx.auditLog.create({ data: { guildId, action: "Semana cerrada", resource: `week:${week}`, context: { participantes: table.length } } });
    if (!table.length) return { alreadyClosed: false };
    const tied = table.filter((r) => r.points === table[0]!.points);
    const chosen = tied[tied.length > 1 ? pick(tied.length) : 0]!;
    return { alreadyClosed: false, ...(await createWinner(tx, guildId, week, 1, chosen.userId, chosen.points, tied.length > 1 ? tied.map((t) => t.userId) : [], settings.rewards.claimHours, now)) };
  });
  if (result.winner) {
    await audit({ guildId, action: "Recompensa asignada", resource: `winner:${result.winner.id}`, context: { userId: result.winner.userId, empate: result.winner.tiedIds }, channel: "logs-staff" });
  }
  return result;
}

/** Expira premios sin reclamar y, si está configurado, pasa al siguiente clasificado. */
export async function expireClaims(now = new Date()): Promise<{ expired: RewardClaim; next?: { winner: WeeklyWinner; claim: RewardClaim } }[]> {
  const due = await db.rewardClaim.findMany({ where: { status: "PENDING", expiresAt: { lte: now } } });
  const results = [];
  for (const claim of due) {
    const settings = await getSettings(claim.guildId);
    const outcome = await withLock(`week:${claim.guildId}`, async (tx) => {
      const updated = await tx.rewardClaim.updateMany({ where: { id: claim.id, status: "PENDING" }, data: { status: "EXPIRED" } });
      if (!updated.count) return null;
      if (!settings.rewards.reassign) return { expired: claim };
      const current = await tx.weeklyWinner.findUniqueOrThrow({ where: { id: claim.winnerId } });
      const previous = await tx.weeklyWinner.findMany({ where: { guildId: claim.guildId, weekKey: current.weekKey } });
      const taken = new Set(previous.map((w) => w.userId));
      const nextUp = (await tx.weeklyRanking.findMany({ where: { guildId: claim.guildId, weekKey: current.weekKey }, orderBy: { position: "asc" } })).find((r) => !taken.has(r.userId));
      // Como máximo tres intentos por semana
      if (!nextUp || previous.length >= 3) return { expired: claim };
      return { expired: claim, next: await createWinner(tx, claim.guildId, current.weekKey, previous.length + 1, nextUp.userId, nextUp.points, [], settings.rewards.claimHours, now) };
    });
    if (outcome) {
      results.push(outcome);
      await audit({ guildId: claim.guildId, action: "Premio expirado", resource: `claim:${claim.id}`, channel: "logs-staff" });
    }
  }
  return results;
}

export async function pendingClaim(guildId: string, userId: string, now = new Date()) {
  return db.rewardClaim.findFirst({ where: { guildId, userId, status: "PENDING", expiresAt: { gt: now } }, include: { winner: true } });
}

/** Marca el premio como reclamado y crea la solicitud de promoción, una sola vez. */
export async function redeemClaim(guildId: string, userId: string, createPromotion: () => Promise<number>): Promise<number> {
  return mutex(`redeem:${guildId}:${userId}`, async () => {
    const claim = await pendingClaim(guildId, userId);
    if (!claim) throw new UserError("No tienes ningún premio pendiente de reclamar (o ya expiró).");
    const promotionId = await createPromotion();
    await db.rewardClaim.update({ where: { id: claim.id }, data: { status: "CLAIMED", claimedAt: new Date(), promotionId } });
    await audit({ guildId, actorId: userId, action: "Recompensa reclamada", resource: `claim:${claim.id}`, channel: "logs-staff" });
    return promotionId;
  });
}
