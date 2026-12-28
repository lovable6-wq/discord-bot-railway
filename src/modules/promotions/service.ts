import type { Promotion } from "@prisma/client";
import { db, isUniqueViolation, mutex } from "../../database/client.js";
import { audit } from "../../services/audit.js";
import { getSettings } from "../../services/settings.js";
import { UserError } from "../../utils/errors.js";
import { resolveTikTok } from "../../utils/tiktok.js";
import { discordTime } from "../../utils/time.js";
import { extraSlots } from "../boosters/service.js";

export const PROMOTION_TYPES = {
  NORMAL: "Promoción normal",
  FEATURED: "Promoción destacada",
  BOOSTER: "Promoción Booster",
  WEEKLY_WINNER: "Ganador semanal",
  ADMIN: "Autorizada por administración",
} as const;
export type PromotionType = keyof typeof PROMOTION_TYPES;

const COUNTED = ["PENDING", "PUBLISHED", "REMOVED", "EXPIRED"];

export interface Quota {
  used: number;
  limit: number;
  windowHours: number;
  nextAllowedAt: Date | null;
}

export async function getQuota(guildId: string, userId: string, now = new Date()): Promise<Quota> {
  const settings = await getSettings(guildId);
  const { limit: base, windowHours, cooldownSeconds } = settings.promotions;
  const limit = base + (await extraSlots(guildId, userId));
  const since = new Date(now.getTime() - windowHours * 3600_000);
  const recent = await db.promotion.findMany({
    where: { guildId, userId, type: "NORMAL", status: { in: COUNTED }, createdAt: { gt: since } },
    orderBy: { createdAt: "asc" },
  });
  const cooldown = await db.promotionCooldown.findUnique({ where: { guildId_userId: { guildId, userId } } });
  const waits: number[] = [];
  if (cooldown) waits.push(cooldown.lastSubmitted.getTime() + cooldownSeconds * 1000);
  if (recent.length >= limit) waits.push(recent[recent.length - limit]!.createdAt.getTime() + windowHours * 3600_000);
  const next = Math.max(0, ...waits);
  return { used: recent.length, limit, windowHours, nextAllowedAt: next > now.getTime() ? new Date(next) : null };
}

/** Valida y reserva una publicación normal. La publicación en Discord va después. */
export async function reservePromotion(
  guildId: string,
  userId: string,
  rawUrl: string,
  options: { now?: Date; resolve?: typeof resolveTikTok } = {},
): Promise<Promotion> {
  const now = options.now ?? new Date();
  const settings = await getSettings(guildId);
  if (!settings.modules.promotions) throw new UserError("Las promociones están desactivadas en este momento.");
  const state = await db.serverSettings.findUnique({ where: { guildId } });
  if (state?.securityLevel === "EMERGENCY") {
    throw new UserError("El servidor está en modo emergencia: las publicaciones están pausadas temporalmente.");
  }
  const link = await (options.resolve ?? resolveTikTok)(rawUrl);

  const promotion = await mutex(`promo:${guildId}:${userId}`, async () => {
    const quota = await getQuota(guildId, userId, now);
    if (quota.nextAllowedAt) {
      const reason = quota.used >= quota.limit ? `Alcanzaste el límite de ${quota.limit} publicaciones cada ${quota.windowHours} h.` : "Espera un momento antes de volver a publicar.";
      throw new UserError(`${reason} Podrás publicar ${discordTime(quota.nextAllowedAt, "R")}.`);
    }
    try {
      const created = await db.promotion.create({
        data: { guildId, userId, url: link.url, videoKey: link.key, activeKey: link.key, createdAt: now },
      });
      await db.promotionCooldown.upsert({
        where: { guildId_userId: { guildId, userId } },
        create: { guildId, userId, lastSubmitted: now },
        update: { lastSubmitted: now },
      });
      return created;
    } catch (error) {
      if (isUniqueViolation(error)) throw new UserError("Ese vídeo ya se publicó en este servidor.");
      throw error;
    }
  });
  await addHistory(promotion.id, "SUBMITTED", userId);
  return promotion;
}

export async function addHistory(promotionId: number, action: string, actorId?: string, detail?: string): Promise<void> {
  await db.promotionHistory.create({ data: { promotionId, action, actorId, detail } });
}

export async function markPublished(id: number, channelId: string, messageId: string): Promise<Promotion> {
  const promotion = await db.promotion.update({
    where: { id },
    data: { status: "PUBLISHED", channelId, messageId, publishedAt: new Date() },
  });
  await addHistory(id, "PUBLISHED");
  await audit({ guildId: promotion.guildId, actorId: promotion.userId, action: "Publicación realizada", resource: `promotion:${id}` });
  return promotion;
}

/** La publicación en Discord falló: se libera el vídeo y no consume cupo. */
export async function markFailed(id: number): Promise<void> {
  const promotion = await db.promotion.update({ where: { id }, data: { status: "FAILED", activeKey: null } });
  await db.promotionCooldown.deleteMany({ where: { guildId: promotion.guildId, userId: promotion.userId } });
  await addHistory(id, "FAILED");
}

export async function removePromotion(guildId: string, id: number, actorId: string): Promise<Promotion> {
  const found = await db.promotion.findFirst({ where: { id, guildId } });
  if (!found) throw new UserError("No existe esa publicación.");
  const promotion = await db.promotion.update({ where: { id }, data: { status: "REMOVED" } });
  await addHistory(id, "REMOVED", actorId);
  await audit({ guildId, actorId, action: "Publicación retirada", resource: `promotion:${id}`, channel: "logs-staff" });
  return promotion;
}

/** Solicitud de destacado. `consented` es falso cuando la propone alguien distinto del creador. */
export async function requestFeatured(input: {
  guildId: string;
  userId: string;
  url: string;
  type: Exclude<PromotionType, "NORMAL">;
  consented: boolean;
  requestedBy: string;
  resolve?: typeof resolveTikTok;
}): Promise<Promotion> {
  const link = await (input.resolve ?? resolveTikTok)(input.url);
  return mutex(`featured:${input.guildId}:${input.userId}`, async () => {
    const open = await db.promotion.findFirst({
      where: {
        guildId: input.guildId,
        videoKey: link.key,
        type: { not: "NORMAL" },
        status: { in: ["AWAITING_CONSENT", "PENDING_APPROVAL", "APPROVED", "ACTIVE"] },
      },
    });
    if (open) throw new UserError("Ese vídeo ya tiene una promoción especial en curso.");
    const promotion = await db.promotion.create({
      data: {
        guildId: input.guildId,
        userId: input.userId,
        url: link.url,
        videoKey: link.key,
        type: input.type,
        status: input.consented ? "PENDING_APPROVAL" : "AWAITING_CONSENT",
      },
    });
    await addHistory(promotion.id, "REQUESTED", input.requestedBy);
    return promotion;
  });
}

async function transition(guildId: string, id: number, from: string, data: { status: string; authorizedById?: string }) {
  const result = await db.promotion.updateMany({ where: { id, guildId, status: from }, data });
  if (result.count === 0) throw new UserError("Esta solicitud ya fue procesada.");
  return db.promotion.findUniqueOrThrow({ where: { id } });
}

export async function answerConsent(guildId: string, id: number, userId: string, accept: boolean): Promise<Promotion> {
  const found = await db.promotion.findFirst({ where: { id, guildId } });
  if (!found || found.userId !== userId) throw new UserError("Solo el creador del vídeo puede responder.");
  const promotion = await transition(guildId, id, "AWAITING_CONSENT", { status: accept ? "PENDING_APPROVAL" : "REJECTED" });
  await addHistory(id, accept ? "CONSENT_GIVEN" : "CONSENT_DENIED", userId);
  return promotion;
}

/** Aprobar reserva la solicitud (APPROVED) para que dos clics no la publiquen dos veces. */
export async function decideFeatured(guildId: string, id: number, actorId: string, approve: boolean): Promise<Promotion> {
  const promotion = await transition(guildId, id, "PENDING_APPROVAL", {
    status: approve ? "APPROVED" : "REJECTED",
    authorizedById: actorId,
  });
  await addHistory(id, approve ? "APPROVED" : "REJECTED", actorId);
  await audit({ guildId, actorId, action: approve ? "Promoción especial aprobada" : "Promoción especial rechazada", resource: `promotion:${id}`, channel: "logs-staff" });
  return promotion;
}

export async function activateFeatured(id: number, channelId: string, messageId: string): Promise<Promotion> {
  const current = await db.promotion.findUniqueOrThrow({ where: { id } });
  const { promotions } = await getSettings(current.guildId);
  const now = new Date();
  const promotion = await db.promotion.update({
    where: { id },
    data: { status: "ACTIVE", channelId, messageId, publishedAt: now, expiresAt: new Date(now.getTime() + promotions.featuredDays * 86400_000) },
  });
  await addHistory(id, "ACTIVATED");
  return promotion;
}

export async function expirePromotions(now = new Date()): Promise<Promotion[]> {
  const due = await db.promotion.findMany({ where: { status: "ACTIVE", expiresAt: { lte: now } } });
  for (const promotion of due) {
    await db.promotion.update({ where: { id: promotion.id }, data: { status: "EXPIRED" } });
    await addHistory(promotion.id, "EXPIRED");
  }
  return due;
}
