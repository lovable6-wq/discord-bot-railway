import type { Promotion } from "@prisma/client";
import type { Guild } from "discord.js";
import { findChannel, requireChannel } from "../../bot/context.js";
import { db } from "../../database/client.js";
import { getSettings } from "../../services/settings.js";
import { UserError } from "../../utils/errors.js";
import { discordTime } from "../../utils/time.js";
import { button, embed, linkButton, row } from "../../utils/ui.js";
import { activateFeatured, markFailed, markPublished, PROMOTION_TYPES, reservePromotion, type PromotionType } from "./service.js";

export async function promotionCard(promotion: Promotion) {
  const user = await db.user.findUnique({ where: { guildId_userId: { guildId: promotion.guildId, userId: promotion.userId } } });
  const special = promotion.type !== "NORMAL";
  const card = embed(
    special ? `⭐ ${PROMOTION_TYPES[promotion.type as PromotionType]}` : "🎬 Nuevo TikTok",
    `**Autor:** <@${promotion.userId}>\n**Enlace:** ${promotion.url}`,
  ).addFields(
    { name: "Fecha", value: discordTime(promotion.publishedAt ?? new Date()), inline: true },
    { name: "Publicación", value: `#${promotion.id}`, inline: true },
    { name: "Estado", value: special ? "Destacada" : "Publicada", inline: true },
  );
  if (special) {
    card.addFields({ name: "Autorizada por", value: promotion.authorizedById ? `<@${promotion.authorizedById}>` : "—", inline: true });
    if (promotion.expiresAt) card.addFields({ name: "Expira", value: discordTime(promotion.expiresAt, "R"), inline: true });
  }
  const buttons = [linkButton(promotion.url, "Abrir TikTok"), button(`promo:report:${promotion.id}`, "Reportar", "Danger")];
  if (user?.tiktokProfile) buttons.push(linkButton(user.tiktokProfile, "Ver perfil"));
  return { embeds: [card], components: [row(...buttons)], allowedMentions: { parse: [] } };
}

/** Valida, registra y publica un enlace enviado por un miembro. */
export async function submitPromotion(guild: Guild, userId: string, url: string): Promise<{ id: number; url: string }> {
  const channel = await requireChannel(guild, "videos-publicados");
  if (!("send" in channel)) throw new UserError("El canal de publicaciones no admite mensajes.");
  const reserved = await reservePromotion(guild.id, userId, url);
  try {
    const card = await promotionCard({ ...reserved, publishedAt: new Date() });
    const message = await channel.send(card);
    await markPublished(reserved.id, channel.id, message.id);
    if ((await getSettings(guild.id)).notifications.dmOnPublish) {
      const member = await guild.members.fetch(userId).catch(() => null);
      await member?.send({ embeds: [embed("✅ Tu TikTok se publicó", message.url)] }).catch(() => {});
    }
    return { id: reserved.id, url: message.url };
  } catch (error) {
    await markFailed(reserved.id);
    throw error;
  }
}

/** Publica un destacado ya aprobado en el canal que corresponde a su tipo. */
export async function publishFeatured(guild: Guild, promotion: Promotion): Promise<string> {
  const key = promotion.type === "FEATURED" || promotion.type === "ADMIN" ? "videos-destacados" : "promociones-especiales";
  const channel = await requireChannel(guild, key);
  if (!("send" in channel)) throw new UserError(`#${key} no admite mensajes.`);
  const card = await promotionCard({ ...promotion, publishedAt: new Date() });
  const message = await channel.send(card);
  const active = await activateFeatured(promotion.id, channel.id, message.id);
  await message.edit(await promotionCard(active));
  if (promotion.type === "BOOSTER") {
    const copy = await findChannel(guild, "promociones-booster");
    if (copy && "send" in copy) await copy.send(await promotionCard(active)).catch(() => {});
  }
  return message.url;
}

/** Tarjeta de aprobación para el equipo. */
export async function sendApprovalRequest(guild: Guild, promotion: Promotion): Promise<void> {
  const channel = await findChannel(guild, "logs-staff");
  if (!channel || !("send" in channel)) return;
  await channel.send({
    embeds: [embed("Solicitud de promoción", `**Autor:** <@${promotion.userId}>\n**Tipo:** ${PROMOTION_TYPES[promotion.type as PromotionType]}\n**Vídeo:** ${promotion.url}\n**Solicitud:** #${promotion.id}`)],
    components: [row(button(`promo:approve:${promotion.id}`, "Aprobar y publicar", "Success"), button(`promo:reject:${promotion.id}`, "Rechazar", "Danger"))],
    allowedMentions: { parse: [] },
  });
}
