import { Client, Events, Options, Partials } from "discord.js";
import { loadEnv } from "./config/env.js";
import { setConfigRole, setOwnerIds } from "./bot/context.js";
import { startHealthServer } from "./bot/health.js";
import { detectIntents, intentState } from "./bot/intents.js";
import { buildJobs } from "./bot/jobs.js";
import { registerAllRoutes } from "./bot/routes.js";
import { COMMANDS } from "./commands/index.js";
import { connectDatabase, db } from "./database/client.js";
import { registerEvents } from "./events/index.js";
import { connectLogChannels } from "./modules/logs/sink.js";
import { startScheduler } from "./modules/maintenance/scheduler.js";
import { logger } from "./utils/logger.js";

async function main(): Promise<void> {
  const env = loadEnv();
  setOwnerIds(env.ownerIds);
  setConfigRole(env.configRoleId);
  registerAllRoutes();

  let client: Client | undefined;
  const server = startHealthServer(env.port, {
    discord: () => client?.isReady() ?? false,
    detail: () => ({
      bot: client?.user?.tag,
      guilds: client?.guilds.cache.size ?? 0,
      problems: client?.isReady()
        ? [
            ...(intentState.members ? [] : ["Activa «Server Members Intent» en el Developer Portal y reinicia."]),
            ...(intentState.content ? [] : ["Activa «Message Content Intent» en el Developer Portal y reinicia."]),
          ]
        : [],
    }),
  });

  await connectDatabase();
  const intents = await detectIntents(env.discordToken);
  client = new Client({
    intents,
    partials: [Partials.GuildMember],
    allowedMentions: { parse: [] },
    makeCache: Options.cacheWithLimits({ ...Options.DefaultMakeCacheSettings, MessageManager: 100 }),
  });
  const allowed = (guildId: string) => !env.guildId || guildId === env.guildId;
  connectLogChannels(client);
  registerEvents(client, allowed);

  let stopScheduler: (() => void) | undefined;
  client.once(Events.ClientReady, async (ready) => {
    logger.info({ bot: ready.user.tag, guilds: ready.guilds.cache.size, ...intentState }, "Bot iniciado correctamente");
    const body = COMMANDS.map((c) => c.data.toJSON());
    for (const guild of ready.guilds.cache.values()) {
      if (!allowed(guild.id)) continue;
      try {
        await guild.commands.set(body);
      } catch (error) {
        logger.error({ err: error, guildId: guild.id }, "No pude registrar comandos: invita el bot con el scope applications.commands");
      }
    }
    stopScheduler = startScheduler(buildJobs(ready, env.timezone, allowed));
  });
  client.on(Events.GuildCreate, (guild) => {
    if (allowed(guild.id)) void guild.commands.set(COMMANDS.map((c) => c.data.toJSON())).catch((error) => logger.error({ err: error }, "Registro de comandos"));
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Apagando");
    stopScheduler?.();
    server.close();
    await client?.destroy();
    await db.$disconnect();
    process.exit(0);
  };
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.on("unhandledRejection", (error) => logger.error({ err: error }, "Promesa rechazada sin manejar"));

  await client.login(env.discordToken);
}

main().catch((error) => {
  logger.fatal({ err: error }, "No se pudo iniciar el bot");
  process.exit(1);
});
