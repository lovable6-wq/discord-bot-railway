import { db, mutex, withLock } from "../../database/client.js";
import { audit } from "../../services/audit.js";
import { getSettings } from "../../services/settings.js";
import { UserError } from "../../utils/errors.js";
import { discordTime } from "../../utils/time.js";

/** value: cupos, periodo en días o color según el beneficio */
export const BENEFITS = {
  role: { label: "Rol especial Booster", value: 0, unit: "" },
  color: { label: "Color exclusivo", value: 0xf47fff, unit: "color" },
  ticketPriority: { label: "Prioridad en tickets", value: 0, unit: "" },
  extraSlots: { label: "Cupos promocionales adicionales", value: 2, unit: "cupos" },
  featured: { label: "Promoción destacada periódica", value: 14, unit: "días entre promociones" },
  channels: { label: "Acceso a canales Booster", value: 0, unit: "" },
  announcements: { label: "Participación en anuncios especiales", value: 0, unit: "" },
  panel: { label: "Panel privado de beneficios", value: 0, unit: "" },
} as const;
export type BenefitKey = keyof typeof BENEFITS;

export interface Benefit {
  key: BenefitKey;
  label: string;
  enabled: boolean;
  value: number;
  unit: string;
}

export async function getBenefits(guildId: string): Promise<Benefit[]> {
  const rows = await db.boosterBenefit.findMany({ where: { guildId } });
  return (Object.keys(BENEFITS) as BenefitKey[]).map((key) => {
    const row = rows.find((r) => r.key === key);
    return { key, label: BENEFITS[key].label, unit: BENEFITS[key].unit, enabled: row?.enabled ?? true, value: row?.value ?? BENEFITS[key].value };
  });
}

export async function getBenefit(guildId: string, key: BenefitKey): Promise<Benefit> {
  return (await getBenefits(guildId)).find((b) => b.key === key)!;
}

export async function setBenefit(guildId: string, key: BenefitKey, patch: { enabled?: boolean; value?: number }): Promise<void> {
  const current = await getBenefit(guildId, key);
  const next = { enabled: patch.enabled ?? current.enabled, value: patch.value ?? current.value };
  await db.boosterBenefit.upsert({
    where: { guildId_key: { guildId, key } },
    create: { guildId, key, ...next },
    update: next,
  });
}

export async function activeBooster(guildId: string, userId: string) {
  return db.booster.findUnique({ where: { guildId_activeKey: { guildId, activeKey: userId } } });
}

export async function extraSlots(guildId: string, userId: string): Promise<number> {
  if (!(await getSettings(guildId)).modules.boosters) return 0;
  if (!(await activeBooster(guildId, userId))) return 0;
  const benefit = await getBenefit(guildId, "extraSlots");
  return benefit.enabled ? benefit.value : 0;
}

/**
 * Sincroniza el estado de impulso de un miembro. Devuelve qué cambió, de modo
 * que repetir el mismo evento no repite avisos ni registros.
 */
export async function setBoostState(guildId: string, userId: string, since: Date | null): Promise<"started" | "ended" | "unchanged"> {
  const change = await withLock(`boost:${guildId}:${userId}`, async (tx) => {
    const active = await tx.booster.findUnique({ where: { guildId_activeKey: { guildId, activeKey: userId } } });
    if (since && !active) {
      await tx.booster.create({ data: { guildId, userId, startedAt: since, activeKey: userId } });
      return "started" as const;
    }
    if (!since && active) {
      await tx.booster.update({ where: { id: active.id }, data: { endedAt: new Date(), activeKey: null } });
      return "ended" as const;
    }
    return "unchanged" as const;
  });
  if (change !== "unchanged") {
    await audit({ guildId, actorId: userId, action: change === "started" ? "Booster activado" : "Booster desactivado", resource: `user:${userId}` });
  }
  return change;
}

export async function featuredAvailability(guildId: string, userId: string, now = new Date()) {
  const benefit = await getBenefit(guildId, "featured");
  const booster = await activeBooster(guildId, userId);
  const claims = await db.boosterClaim.findMany({ where: { guildId, userId, benefit: "featured" }, orderBy: { createdAt: "desc" } });
  // Las solicitudes rechazadas devuelven el cupo
  const rejected = new Set(
    (await db.promotion.findMany({ where: { id: { in: claims.flatMap((c) => c.promotionId ?? []) }, status: "REJECTED" } })).map((p) => p.id),
  );
  const used = claims.filter((c) => !c.promotionId || !rejected.has(c.promotionId));
  const last = used[0];
  const nextAt = last ? new Date(last.createdAt.getTime() + Math.max(1, benefit.value) * 86400_000) : null;
  const available = Boolean(booster && benefit.enabled && (!nextAt || nextAt <= now));
  return { isBooster: Boolean(booster), enabled: benefit.enabled, available, used: used.length, nextAt: nextAt && nextAt > now ? nextAt : null };
}

export async function claimFeatured(guildId: string, userId: string, create: () => Promise<number>): Promise<number> {
  return mutex(`claim:${guildId}:${userId}`, async () => {
    const status = await featuredAvailability(guildId, userId);
    if (!status.isBooster) throw new UserError("Este beneficio es solo para quienes impulsan el servidor.");
    if (!status.enabled) throw new UserError("La promoción Booster está desactivada.");
    if (!status.available) throw new UserError(`Ya usaste tu promoción. La siguiente estará disponible ${discordTime(status.nextAt!, "R")}.`);
    const promotionId = await create();
    await db.boosterClaim.create({ data: { guildId, userId, benefit: "featured", promotionId } });
    return promotionId;
  });
}
