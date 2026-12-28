import type { AnnouncementHistory } from "@prisma/client";
import { db, withLock } from "../../database/client.js";
import { audit } from "../../services/audit.js";
import { getSettings } from "../../services/settings.js";
import { UserError } from "../../utils/errors.js";
import { discordTime } from "../../utils/time.js";

export const ANNOUNCEMENT_TYPES = {
  info: { label: "Anuncio informativo", channel: "anuncios" },
  event: { label: "Anuncio de evento", channel: "anuncios" },
  featured: { label: "Promoción destacada", channel: "videos-destacados" },
  winner: { label: "Ganador semanal", channel: "promociones-especiales" },
  booster: { label: "Anuncio Booster", channel: "anuncios-booster" },
  maintenance: { label: "Aviso de mantenimiento", channel: "anuncios" },
  security: { label: "Aviso de seguridad", channel: "anuncios" },
} as const;
export type AnnouncementType = keyof typeof ANNOUNCEMENT_TYPES;

export const MENTIONS = { NONE: "Sin mención", TIKTOK: "@Avisos TikTok", GENERAL: "@Avisos generales", BOOSTER: "@Booster", EVERYONE: "@everyone" } as const;
export type Mention = keyof typeof MENTIONS;

/** Comprueba canal, frecuencia y separación de @everyone. */
export async function checkEveryone(guildId: string, channelKey: string, now = new Date()): Promise<void> {
  const { mentions } = await getSettings(guildId);
  if (!mentions.channels.includes(channelKey)) throw new UserError(`#${channelKey} no permite menciones globales.`);
  if (mentions.everyonePerWeek === 0) throw new UserError("Las menciones @everyone están desactivadas.");
  const recent = await db.announcementHistory.findMany({
    where: { guildId, mention: "EVERYONE", status: { in: ["PUBLISHING", "PUBLISHED"] }, publishedAt: { gt: new Date(now.getTime() - 7 * 86400_000) } },
    orderBy: { publishedAt: "desc" },
  });
  if (recent.length >= mentions.everyonePerWeek) {
    const free = new Date(recent[mentions.everyonePerWeek - 1]!.publishedAt!.getTime() + 7 * 86400_000);
    throw new UserError(`Ya se usó el máximo de ${mentions.everyonePerWeek} @everyone por semana. Disponible ${discordTime(free, "R")}.`);
  }
  const last = recent[0]?.publishedAt;
  if (last) {
    const free = new Date(last.getTime() + mentions.minHoursBetween * 3600_000);
    if (free > now) throw new UserError(`Deben pasar ${mentions.minHoursBetween} h entre menciones globales. Disponible ${discordTime(free, "R")}.`);
  }
}

export async function createDraft(input: { guildId: string; type: AnnouncementType; title: string; body: string; authorId: string }): Promise<AnnouncementHistory> {
  if (!(await getSettings(input.guildId)).modules.announcements) throw new UserError("El módulo de anuncios está desactivado.");
  return db.announcementHistory.create({ data: { ...input, channelKey: ANNOUNCEMENT_TYPES[input.type].channel } });
}

export async function setMention(guildId: string, id: number, mention: Mention): Promise<AnnouncementHistory> {
  if (!(mention in MENTIONS)) throw new UserError("Mención no válida.");
  const result = await db.announcementHistory.updateMany({ where: { id, guildId, status: "DRAFT" }, data: { mention } });
  if (!result.count) throw new UserError("Ese borrador ya no se puede editar.");
  return db.announcementHistory.findUniqueOrThrow({ where: { id } });
}

export async function cancelDraft(guildId: string, id: number, actorId: string): Promise<void> {
  const result = await db.announcementHistory.updateMany({ where: { id, guildId, status: "DRAFT" }, data: { status: "CANCELLED" } });
  if (!result.count) throw new UserError("Ese anuncio ya no se puede cancelar.");
  await audit({ guildId, actorId, action: "Anuncio cancelado", resource: `announcement:${id}`, channel: "logs-staff" });
}

/** Reserva el anuncio de forma atómica: dos clics no lo publican dos veces ni superan el límite. */
export async function reserveAnnouncement(guildId: string, id: number, approverId: string, now = new Date()): Promise<AnnouncementHistory> {
  return withLock(`announce:${guildId}`, async () => {
    const draft = await db.announcementHistory.findFirst({ where: { id, guildId, status: "DRAFT" } });
    if (!draft) throw new UserError("Ese anuncio ya fue publicado o cancelado.");
    if (draft.mention === "EVERYONE") await checkEveryone(guildId, draft.channelKey, now);
    return db.announcementHistory.update({ where: { id }, data: { status: "PUBLISHING", approvedById: approverId, publishedAt: now } });
  });
}

export async function finishAnnouncement(id: number, messageId: string, publisherId: string): Promise<void> {
  const row = await db.announcementHistory.update({ where: { id }, data: { status: "PUBLISHED", messageId } });
  await audit({
    guildId: row.guildId,
    actorId: publisherId,
    action: row.mention === "EVERYONE" ? "Mención global publicada" : "Anuncio publicado",
    resource: `announcement:${id}`,
    context: { autor: row.authorId, autorizadoPor: row.approvedById, mencion: row.mention },
    channel: "logs-staff",
  });
}

export async function revertAnnouncement(id: number): Promise<void> {
  await db.announcementHistory.update({ where: { id }, data: { status: "DRAFT", approvedById: null, publishedAt: null } });
}
