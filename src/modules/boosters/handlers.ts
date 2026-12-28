import type { Guild, GuildMember } from "discord.js";
import { findRole } from "../../bot/context.js";
import { route } from "../../bot/router.js";
import { db } from "../../database/client.js";
import { audit } from "../../services/audit.js";
import { getSettings, isInstalled } from "../../services/settings.js";
import { UserError } from "../../utils/errors.js";
import { logger } from "../../utils/logger.js";
import { discordTime } from "../../utils/time.js";
import { embed, modal, ok } from "../../utils/ui.js";
import { withChannelLinks } from "../tutorials/content.js";
import { requestFeatured } from "../promotions/service.js";
import { sendApprovalRequest } from "../promotions/ui.js";
import { activeBooster, claimFeatured, featuredAvailability, getBenefit, getBenefits, setBoostState } from "./service.js";

/** Alinea rol y registro con el estado real de impulso del miembro. */
export async function syncBooster(member: GuildMember, notify = true): Promise<void> {
  const settings = await getSettings(member.guild.id);
  if (!(await isInstalled(member.guild.id)) || !settings.modules.boosters) return;
  const change = await setBoostState(member.guild.id, member.id, member.premiumSince);
  const role = await findRole(member.guild, "booster");
  if (role) {
    const wanted = member.premiumSince !== null && (await getBenefit(member.guild.id, "role")).enabled;
    const has = member.roles.cache.has(role.id);
    try {
      if (wanted && !has) await member.roles.add(role, "Server Boost detectado");
      if (!wanted && has) await member.roles.remove(role, "Fin del Server Boost");
    } catch (error) {
      logger.warn({ err: error }, "No pude actualizar el rol Booster: revisa permisos y jerarquía");
    }
  }
  if (change === "started" && notify && settings.notifications.dmOnBoost) {
    const text = await withChannelLinks(member.guild.id, "Gracias por impulsar el servidor. Tus beneficios están en <#beneficios-booster>.");
    await member.send({ embeds: [embed("💎 Beneficios activados", text)] }).catch(() => {});
  }
}

export async function reconcileBoosters(guild: Guild): Promise<number> {
  const members = await guild.members.fetch();
  const recorded = new Set((await db.booster.findMany({ where: { guildId: guild.id, activeKey: { not: null } } })).map((b) => b.userId));
  let touched = 0;
  for (const member of members.values()) {
    if (member.premiumSince || recorded.has(member.id)) {
      await syncBooster(member, false);
      touched++;
    }
    recorded.delete(member.id);
  }
  // Quienes salieron del servidor dejan de impulsar
  for (const userId of recorded) await setBoostState(guild.id, userId, null);
  return touched;
}

export function registerBoosterRoutes(): void {
  route("boost:panel", "member", "reply", async ({ i, guild, member }) => {
    const booster = await activeBooster(guild.id, member.id);
    if (!booster) throw new UserError("Este panel es solo para Boosters activos.");
    if (!(await getBenefit(guild.id, "panel")).enabled) throw new UserError("El panel privado está desactivado.");
    const status = await featuredAvailability(guild.id, member.id);
    const benefits = (await getBenefits(guild.id)).filter((b) => b.enabled);
    await i.editReply({
      embeds: [embed("💎 Tu panel Booster", `Impulsas desde ${discordTime(booster.startedAt, "d")}.`).addFields(
        { name: "Promociones disponibles", value: status.available ? "1" : "0", inline: true },
        { name: "Utilizadas", value: String(status.used), inline: true },
        { name: "Siguiente", value: status.available ? "Disponible ahora" : status.nextAt ? discordTime(status.nextAt, "R") : "No activa", inline: true },
        { name: "Beneficios activos", value: benefits.map((b) => `• ${b.label}`).join("\n") || "—" },
      )],
    });
  });
  route("boost:request", "member", "modal", async ({ i, guild, member }) => {
    if (i.isModalSubmit()) return;
    if (!(await activeBooster(guild.id, member.id))) throw new UserError("Este beneficio es solo para quienes impulsan el servidor.");
    await i.showModal(modal("boost:send", "Promoción Booster", [{ id: "url", label: "Enlace de tu vídeo de TikTok" }]));
  });
  route("boost:send", "member", "reply", async ({ i, guild, member, field }) => {
    if (!(await getSettings(guild.id)).modules.boosters) throw new UserError("El módulo Booster está desactivado.");
    const id = await claimFeatured(guild.id, member.id, async () => {
      const promotion = await requestFeatured({ guildId: guild.id, userId: member.id, url: field("url"), type: "BOOSTER", consented: true, requestedBy: member.id });
      return promotion.id;
    });
    const promotion = await db.promotion.findUniqueOrThrow({ where: { id } });
    await sendApprovalRequest(guild, promotion);
    await audit({ guildId: guild.id, actorId: member.id, action: "Beneficio Booster solicitado", resource: `promotion:${id}` });
    await i.editReply(ok(`Solicitud #${id} enviada. Si se rechaza, recuperas el cupo.`));
  });
}
