import type { Client, Guild } from "discord.js";
import { db } from "../database/client.js";
import { getSettings, isInstalled } from "../services/settings.js";
import { logger } from "../utils/logger.js";
import { nextMonday, previousWeekKey } from "../utils/time.js";
import { reconcileBoosters } from "../modules/boosters/handlers.js";
import { selfHeal } from "../modules/maintenance/diagnostics.js";
import { every, type Job } from "../modules/maintenance/scheduler.js";
import { publishPanel } from "../modules/panels/publisher.js";
import { expirePromotions } from "../modules/promotions/service.js";
import { notifyWinners } from "../modules/rewards/handlers.js";
import { closeWeek, expireClaims } from "../modules/rewards/service.js";
import { decayLevels } from "../modules/security/service.js";
import { intentState } from "./intents.js";

export function buildJobs(client: Client<true>, timezone: string, allowed: (id: string) => boolean): Job[] {
  const guilds = () => [...client.guilds.cache.values()].filter((g) => allowed(g.id));
  const each = async (fn: (g: Guild) => Promise<unknown>) => {
    const failures: unknown[] = [];
    for (const guild of guilds()) await fn(guild).catch((error) => failures.push(error));
    if (failures.length) throw failures[0];
  };
  return [
    {
      // Revisión cada 5 min: el cierre es idempotente y usa la zona de cada servidor
      name: "weekly-close",
      next: (now) => new Date(Math.min(nextMonday(now, timezone).getTime(), now.getTime() + 300_000)),
      run: () => each(async (guild) => {
        const state = await db.serverSettings.findUnique({ where: { guildId: guild.id } });
        if (!state?.installedAt) return;
        const { timezone: zone } = await getSettings(guild.id);
        const week = previousWeekKey(new Date(), zone);
        // No cerrar semanas anteriores a la instalación
        if (week >= previousWeekKey(new Date(state.installedAt.getTime() + 7 * 86400_000), zone)) await closeWeek(guild.id, week);
        await notifyWinners(guild);
      }),
    },
    { name: "claim-expiry", next: every(300), run: async () => { await expireClaims(); await each(notifyWinners); } },
    {
      name: "promo-expiry",
      next: every(600),
      run: async () => {
        for (const promotion of await expirePromotions()) {
          const channel = promotion.channelId ? await client.channels.fetch(promotion.channelId).catch(() => null) : null;
          if (channel?.isTextBased() && promotion.messageId) {
            const message = await channel.messages.fetch(promotion.messageId).catch(() => null);
            await message?.edit({ content: "⌛ Promoción finalizada." }).catch((error) => logger.debug({ err: error }, "No pude marcar la promoción"));
          }
        }
      },
    },
    { name: "health", next: every(600), run: () => each(selfHeal) },
    { name: "status-panel", next: every(900), run: () => each((g) => publishPanel(g, "status")) },
    { name: "booster-reconcile", next: every(3600), run: async () => { if (intentState.members) await each(async (g) => (await isInstalled(g.id)) && reconcileBoosters(g)); } },
    { name: "security-decay", next: every(300), run: () => decayLevels() },
  ];
}
