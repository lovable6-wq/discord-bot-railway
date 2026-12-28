import type { Guild } from "discord.js";
import { db, databaseOk } from "../../database/client.js";
import { embed } from "../../utils/ui.js";
import { discordTime } from "../../utils/time.js";
import { getLevel, LEVELS } from "../security/service.js";

export async function stats(guild: Guild) {
  const guildId = guild.id;
  const database = await databaseOk();
  const [publications, pending, tickets, boosters, alerts, settings] = await Promise.all([
    db.promotion.count({ where: { guildId, status: { in: ["PUBLISHED", "ACTIVE", "EXPIRED"] } } }),
    db.promotion.count({ where: { guildId, status: { in: ["PENDING_APPROVAL", "AWAITING_CONSENT"] } } }),
    db.ticket.count({ where: { guildId, status: "OPEN" } }),
    db.booster.count({ where: { guildId, activeKey: { not: null } } }),
    db.securityEvent.count({ where: { guildId, createdAt: { gt: new Date(Date.now() - 86400_000) } } }),
    db.serverSettings.findUnique({ where: { guildId } }),
  ]);
  return { database, publications, pending, tickets, boosters, alerts, level: await getLevel(guildId), lastSync: settings?.lastSyncAt ?? null };
}

export async function statusEmbed(guild: Guild) {
  const s = await stats(guild);
  return embed("📊 Estado del servidor").addFields(
    { name: "Bot", value: guild.client.isReady() ? "🟢 En línea" : "🔴 Desconectado", inline: true },
    { name: "PostgreSQL", value: s.database ? "🟢 Conectado" : "🔴 Sin conexión", inline: true },
    { name: "Seguridad", value: LEVELS[s.level], inline: true },
    { name: "Miembros", value: String(guild.memberCount), inline: true },
    { name: "Publicaciones", value: String(s.publications), inline: true },
    { name: "Promociones pendientes", value: String(s.pending), inline: true },
    { name: "Tickets abiertos", value: String(s.tickets), inline: true },
    { name: "Boosters", value: String(s.boosters), inline: true },
    { name: "Alertas (24 h)", value: String(s.alerts), inline: true },
    { name: "Última sincronización", value: s.lastSync ? discordTime(s.lastSync, "R") : "Nunca" },
  );
}
