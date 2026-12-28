import cron from "node-cron";
import type { Client, Guild } from "discord.js";
import { VERIFY } from "../config/constants.js";
import { db } from "../db/client.js";
import { resourceId } from "../db/resources.js";
import type { Context } from "../interactions/context.js";
import { audit } from "../modules/logs/audit.js";
import { runSetup } from "../setup/runner.js";
import { logger } from "../utils/logger.js";
import { Level } from "../utils/permissions.js";

/** Expulsa (si está activado) a quien entró después de activarlo y no se verificó en 24 h. */
export async function kickUnverified(guild: Guild, context: Context, now = Date.now()) {
  const config = await db.guildConfig.findUnique({ where: { guildId: guild.id } });
  const verified = await resourceId(guild.id, "role:verificado");
  if (!config?.unverifiedKick || !config.kickEnabledAt || !verified) return 0;
  let kicked = 0;
  for (const member of (await guild.members.fetch()).values()) {
    const joined = member.joinedTimestamp ?? now;
    if (member.user.bot || member.roles.cache.has(verified) || !member.kickable) continue;
    if (joined < config.kickEnabledAt.getTime() || now - joined < VERIFY.kickAfterMs) continue;
    if ((await context.levelOf(member)) > Level.Member) continue;
    const record = await db.member.findUnique({ where: { guildId_userId: { guildId: guild.id, userId: member.id } } });
    if (record?.reviewStatus === "pending") continue;
    await member.kick("Sin verificar tras 24 h");
    await audit(guild, "expulsion_sin_verificar", {
      userId: member.id,
      text: `<@${member.id}> expulsado: no se verificó en 24 h.`,
    });
    kicked++;
  }
  return kicked;
}

export function startJobs(client: Client<true>, context: Context) {
  const guild = () => client.guilds.cache.get(context.env.GUILD_ID);
  const job = (name: string, expression: string, task: (g: Guild) => Promise<unknown>) =>
    cron.schedule(
      expression,
      async () => {
        const g = guild();
        if (!g) return;
        await task(g).catch((error) =>
          logger.error({ module: "jobs", event: name, guildId: g.id, err: error }, "Falló la tarea"),
        );
      },
      { timezone: context.env.TZ, noOverlap: true },
    );
  const tasks = [
    job("repair", "*/30 * * * *", (g) => runSetup(g, context.env, 350, true)),
    job("unverified", "15 * * * *", (g) => kickUnverified(g, context)),
  ];
  return () => tasks.forEach((t) => void t.stop());
}
