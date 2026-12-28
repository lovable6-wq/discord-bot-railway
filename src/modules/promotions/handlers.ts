import type { Message } from "discord.js";
import { channelId, hasLevel } from "../../bot/context.js";
import { route } from "../../bot/router.js";
import { db } from "../../database/client.js";
import { audit } from "../../services/audit.js";
import { UserError } from "../../utils/errors.js";
import { logger } from "../../utils/logger.js";
import { extractTikTokUrl, parseProfile } from "../../utils/tiktok.js";
import { discordTime } from "../../utils/time.js";
import { button, embed, modal, ok, row } from "../../utils/ui.js";
import { reportPromotion } from "../security/reports.js";
import { answerConsent, decideFeatured, getQuota, PROMOTION_TYPES, removePromotion, requestFeatured, type PromotionType } from "./service.js";
import { publishFeatured, sendApprovalRequest, submitPromotion } from "./ui.js";

const STATUS: Record<string, string> = {
  PENDING: "en proceso", PUBLISHED: "publicada", REMOVED: "retirada", FAILED: "falló", EXPIRED: "expirada",
  AWAITING_CONSENT: "esperando tu permiso", PENDING_APPROVAL: "pendiente de aprobación", APPROVED: "aprobada", ACTIVE: "activa", REJECTED: "rechazada",
};

/** Mensajes en #subir-tiktok: requiere la intención Message Content. */
export async function onUploadMessage(message: Message<true>): Promise<boolean> {
  if (message.channelId !== (await channelId(message.guildId, "subir-tiktok"))) return false;
  if (message.member && (await hasLevel(message.member, "staff")) && !extractTikTokUrl(message.content)) return true;
  const url = extractTikTokUrl(message.content);
  let reply: string;
  try {
    if (!url) throw new UserError("Aquí solo se envían enlaces de TikTok.");
    const result = await submitPromotion(message.guild, message.author.id, url);
    reply = `✅ Publicado: ${result.url}`;
  } catch (error) {
    if (!(error instanceof UserError)) logger.error({ err: error }, "Fallo al publicar");
    reply = `❌ ${error instanceof UserError ? error.message : "No pude publicar tu vídeo. Inténtalo de nuevo."}`;
  }
  await message.delete().catch(() => {});
  const notice = await message.channel.send({ content: `<@${message.author.id}> ${reply}`, allowedMentions: { users: [message.author.id] } });
  setTimeout(() => notice.delete().catch(() => {}), 20000);
  return true;
}

export function registerPromotionRoutes(): void {
  route("promo:submit", "member", "modal", async ({ i }) => {
    if (i.isModalSubmit()) return;
    await i.showModal(modal("promo:send", "Publicar un TikTok", [{ id: "url", label: "Enlace de tu vídeo", placeholder: "https://www.tiktok.com/@usuario/video/…" }]));
  });
  route("promo:send", "member", "reply", async ({ i, guild, member, field }) => {
    const result = await submitPromotion(guild, member.id, field("url"));
    await i.editReply(ok(`Tu vídeo se publicó: ${result.url}`));
  });

  route("promo:mine", "member", "reply", async ({ i, guild, member }) => {
    const quota = await getQuota(guild.id, member.id);
    const mine = await db.promotion.findMany({ where: { guildId: guild.id, userId: member.id }, orderBy: { id: "desc" }, take: 10 });
    const list = mine.map((p) => `**#${p.id}** ${PROMOTION_TYPES[p.type as PromotionType]} · ${STATUS[p.status] ?? p.status} · ${discordTime(p.createdAt, "R")}\n${p.url}`);
    await i.editReply({
      embeds: [embed("Tus publicaciones", `Usadas: **${quota.used}/${quota.limit}** cada ${quota.windowHours} h.\n${quota.nextAllowedAt ? `Podrás publicar ${discordTime(quota.nextAllowedAt, "R")}.` : "Puedes publicar ahora."}\n\n${list.join("\n") || "Aún no has publicado."}`)],
    });
  });

  route("promo:profile", "member", "modal", async ({ i, guild, member }) => {
    if (i.isModalSubmit()) return;
    const user = await db.user.findUnique({ where: { guildId_userId: { guildId: guild.id, userId: member.id } } });
    await i.showModal(modal("promo:saveprofile", "Tu perfil de TikTok", [{ id: "url", label: "Enlace del perfil (vacío para quitar)", value: user?.tiktokProfile ?? "", required: false }]));
  });
  route("promo:saveprofile", "member", "reply", async ({ i, guild, member, field }) => {
    const raw = field("url");
    const profile = raw ? parseProfile(raw) : null;
    if (raw && !profile) throw new UserError("Usa un enlace como https://www.tiktok.com/@usuario");
    await db.user.upsert({
      where: { guildId_userId: { guildId: guild.id, userId: member.id } },
      create: { guildId: guild.id, userId: member.id, tiktokProfile: profile },
      update: { tiktokProfile: profile },
    });
    await i.editReply(ok(profile ? "Perfil guardado. Aparecerá en tus próximas tarjetas." : "Perfil eliminado."));
  });

  route("promo:featured", "member", "modal", async ({ i }) => {
    if (i.isModalSubmit()) return;
    await i.showModal(modal("promo:askfeatured", "Solicitar destacado", [{ id: "url", label: "Enlace de tu vídeo" }]));
  });
  route("promo:askfeatured", "member", "reply", async ({ i, guild, member, field }) => {
    const promotion = await requestFeatured({ guildId: guild.id, userId: member.id, url: field("url"), type: "FEATURED", consented: true, requestedBy: member.id });
    await sendApprovalRequest(guild, promotion);
    await i.editReply(ok(`Solicitud #${promotion.id} enviada al equipo. Al enviarla autorizas su difusión en el servidor.`));
  });

  route("promo:approve", "admin", "reply", async ({ i, guild, member, args }) => {
    const promotion = await decideFeatured(guild.id, Number(args[0]), member.id, true);
    try {
      const url = await publishFeatured(guild, promotion);
      await i.editReply(ok(`Publicada: ${url}`));
    } catch (error) {
      await db.promotion.update({ where: { id: promotion.id }, data: { status: "PENDING_APPROVAL" } });
      throw error;
    }
  });
  route("promo:reject", "admin", "reply", async ({ i, guild, member, args }) => {
    await decideFeatured(guild.id, Number(args[0]), member.id, false);
    await i.editReply(ok("Solicitud rechazada."));
  });

  route("promo:consent", "member", "reply", async ({ i, guild, member, args }) => {
    const accept = args[1] === "yes";
    const promotion = await answerConsent(guild.id, Number(args[0]), member.id, accept);
    if (accept) await sendApprovalRequest(guild, promotion);
    await i.editReply(ok(accept ? "Gracias. El equipo revisará la promoción." : "Entendido, no se publicará."));
  });

  // Propuesta del equipo: el creador debe dar permiso
  route("promo:propose", "admin", "modal", async ({ i, args }) => {
    if (i.isModalSubmit()) return;
    await i.showModal(modal(`promo:doPropose:${args[0]}`, "Proponer promoción", [
      { id: "user", label: "ID del creador del vídeo" },
      { id: "url", label: "Enlace del vídeo" },
    ]));
  });
  route("promo:doPropose", "admin", "reply", async ({ i, guild, member, field }) => {
    const target = await guild.members.fetch(field("user")).catch(() => null);
    if (!target) throw new UserError("No encuentro a ese miembro. Copia su ID de usuario.");
    const own = target.id === member.id;
    const promotion = await requestFeatured({ guildId: guild.id, userId: target.id, url: field("url"), type: "ADMIN", consented: own, requestedBy: member.id });
    if (own) await sendApprovalRequest(guild, promotion);
    else {
      const sent = await target.send({
        embeds: [embed("¿Podemos destacar tu vídeo?", `El equipo de **${guild.name}** quiere promocionar ${promotion.url}. Solo se publicará si aceptas.`)],
        components: [row(button(`dm:consent:${guild.id}:${promotion.id}:yes`, "Acepto", "Success"), button(`dm:consent:${guild.id}:${promotion.id}:no`, "No", "Danger"))],
      }).catch(() => null);
      if (!sent) {
        await db.promotion.update({ where: { id: promotion.id }, data: { status: "REJECTED" } });
        throw new UserError("No pude enviarle un mensaje privado, así que no hay consentimiento. Pídele que lo solicite desde el panel de promociones.");
      }
    }
    await i.editReply(ok(own ? "Enviada a aprobación." : "Le pedí permiso al creador por mensaje privado."));
  });

  route("promo:report", "member", "modal", async ({ i, args }) => {
    if (i.isModalSubmit()) return;
    await i.showModal(modal(`promo:doReport:${args[0]}`, "Reportar publicación", [{ id: "reason", label: "¿Qué ocurre?", long: true, max: 500 }]));
  });
  route("promo:doReport", "member", "reply", async ({ i, guild, member, args, field }) => {
    await reportPromotion(guild, Number(args[0]), member.id, field("reason"));
    await i.editReply(ok("Reporte enviado al equipo."));
  });
  route("promo:remove", "staff", "reply", async ({ i, guild, member, args }) => {
    const promotion = await removePromotion(guild.id, Number(args[0]), member.id);
    if (promotion.channelId && promotion.messageId) {
      const channel = await guild.channels.fetch(promotion.channelId).catch(() => null);
      if (channel?.isTextBased()) await channel.messages.delete(promotion.messageId).catch(() => {});
    }
    await audit({ guildId: guild.id, actorId: member.id, action: "Publicación eliminada de Discord", resource: `promotion:${promotion.id}`, channel: "logs-staff" });
    await i.editReply(ok(`Publicación #${promotion.id} retirada.`));
  });
}
