import type { Client } from "discord.js";
import { findChannel } from "../../bot/context.js";
import { setLogSink } from "../../services/audit.js";
import { embed } from "../../utils/ui.js";

/** Refleja cada registro en su canal de Discord. */
export function connectLogChannels(client: Client): void {
  setLogSink(async (entry) => {
    const guild = client.guilds.cache.get(entry.guildId);
    if (!guild) return;
    const channel = await findChannel(guild, entry.channel && entry.channel !== "none" ? entry.channel : "logs");
    if (!channel || !("send" in channel)) return;
    const lines = [
      entry.actorId ? `**Responsable:** <@${entry.actorId}>` : "**Responsable:** sistema",
      `**Resultado:** ${entry.result ?? "OK"}`,
      entry.resource ? `**Recurso:** ${entry.resource}` : "",
      entry.context ? `**Contexto:** \`${JSON.stringify(entry.context).slice(0, 700)}\`` : "",
    ].filter(Boolean);
    await channel.send({ embeds: [embed(`#${entry.id} · ${entry.action}`, lines.join("\n")).setTimestamp(entry.createdAt)], allowedMentions: { parse: [] } });
  });
}
