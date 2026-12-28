import type { Guild } from "discord.js";
import { findChannel } from "../../bot/context.js";
import { db } from "../../database/client.js";
import { UserError } from "../../utils/errors.js";
import { button, embed, row } from "../../utils/ui.js";
import { recordEvent } from "./service.js";

export async function reportPromotion(guild: Guild, promotionId: number, reporterId: string, reason: string): Promise<void> {
  const promotion = await db.promotion.findFirst({ where: { id: promotionId, guildId: guild.id } });
  if (!promotion) throw new UserError("Esa publicación no existe.");
  if (promotion.userId === reporterId) throw new UserError("No puedes reportar tu propia publicación.");
  const refId = `${promotionId}:${reporterId}`;
  if (await db.securityEvent.findFirst({ where: { guildId: guild.id, type: "report", refId } })) throw new UserError("Ya reportaste esta publicación.");
  const event = await recordEvent({ guildId: guild.id, type: "report", severity: "low", userId: reporterId, detail: reason, refId });
  const channel = await findChannel(guild, "alertas-seguridad");
  if (channel && "send" in channel) {
    await channel.send({
      embeds: [embed("🚩 Publicación reportada", `**#${promotionId}** de <@${promotion.userId}>\n${promotion.url}\n**Reporta:** <@${reporterId}>\n**Motivo:** ${reason}`)],
      components: [row(button(`sec:valid:${event.id}`, "Válido: retirar", "Danger"), button(`sec:dismiss:${event.id}`, "Descartar"))],
      allowedMentions: { parse: [] },
    });
  }
}
