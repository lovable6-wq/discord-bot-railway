import { Client, Events, GatewayIntentBits as I, Options, Partials } from "discord.js";
import { registerCommands } from "./commands/register.js";
import { loadEnv } from "./config/env.js";
import { connectDatabase, databaseAlive, db } from "./db/client.js";
import { startHealthServer } from "./health.js";
import { createContext } from "./interactions/context.js";
import { route } from "./interactions/router.js";
import { startJobs } from "./jobs/index.js";
import { resourceId } from "./db/resources.js";
import { runSetup } from "./setup/runner.js";
import { logger } from "./utils/logger.js";

const fatal = (event: string) => (error: unknown) => {
  logger.fatal({ module: "process", event, err: error }, "Error no controlado");
  process.exit(1);
};
process.on("unhandledRejection", fatal("unhandledRejection"));
process.on("uncaughtException", fatal("uncaughtException"));

async function main() {
  const env = loadEnv();
  const context = createContext(env);
  const client = new Client({
    intents: [
      I.Guilds,
      I.GuildMembers,
      I.GuildMessages,
      I.MessageContent,
      I.GuildModeration,
      I.GuildWebhooks,
      I.GuildInvites,
      I.GuildVoiceStates,
      I.AutoModerationExecution,
      I.AutoModerationConfiguration,
      I.DirectMessages,
      I.GuildScheduledEvents,
    ],
    partials: [Partials.Message, Partials.Channel, Partials.GuildMember],
    allowedMentions: { parse: [] },
    makeCache: Options.cacheWithLimits({ ...Options.DefaultMakeCacheSettings, MessageManager: 100 }),
  });
  const server = startHealthServer(env.PORT, {
    discord: () => client.isReady(),
    database: databaseAlive,
    ping: () => client.ws.ping,
    guilds: () => client.guilds.cache.size,
  });
  await connectDatabase();

  let accepting = true;
  let stopJobs: (() => void) | undefined;
  const pending = new Set<Promise<unknown>>();
  const track = (task: Promise<unknown>) => {
    pending.add(task);
    void task.finally(() => pending.delete(task));
  };

  client.on(Events.InteractionCreate, (interaction) => {
    if (accepting) track(route(interaction, context));
  });
  // El rol booster propio sigue a premiumSince.
  client.on(Events.GuildMemberUpdate, (_old, member) => {
    if (member.guild.id !== env.GUILD_ID) return;
    track(
      (async () => {
        const role = await resourceId(member.guild.id, "role:booster");
        if (!role || Boolean(member.premiumSince) === member.roles.cache.has(role)) return;
        await (member.premiumSince ? member.roles.add(role, "Boost") : member.roles.remove(role, "Fin del boost"));
      })().catch((error) =>
        logger.warn({ module: "boost", event: "sync_failed", userId: member.id, err: error }, "Rol booster"),
      ),
    );
  });
  client.on(Events.Error, (error) =>
    logger.error({ module: "discord", event: "client_error", err: error }, "Error del cliente"),
  );
  client.once(Events.ClientReady, async (ready) => {
    logger.info({ module: "discord", event: "ready", bot: ready.user.tag }, "Bot iniciado");
    const guild = ready.guilds.cache.get(env.GUILD_ID);
    if (!guild)
      return logger.error(
        { module: "discord", event: "no_guild", guildId: env.GUILD_ID },
        "El bot no está en el servidor configurado",
      );
    try {
      await registerCommands(env, env.CLIENT_ID ?? ready.application.id);
      await runSetup(guild, env);
    } catch (error) {
      logger.error(
        { module: "setup", event: "startup_failed", guildId: guild.id, err: error },
        "Falló el arranque del servidor",
      );
    }
    stopJobs = startJobs(ready, context);
  });

  const shutdown = async (signal: string) => {
    logger.info({ module: "process", event: "shutdown", signal }, "Apagando");
    accepting = false;
    stopJobs?.();
    await Promise.race([Promise.allSettled([...pending]), new Promise((r) => setTimeout(r, 8000))]);
    await client.destroy();
    server.close();
    await db.$disconnect();
    process.exit(0);
  };
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));

  try {
    await client.login(env.DISCORD_TOKEN);
  } catch (error) {
    if (/disallowed intents/i.test((error as Error).message)) {
      logger.fatal("Activa «Server Members Intent» y «Message Content Intent» en el Developer Portal → Bot.");
    }
    throw error;
  }
}

main().catch(fatal("startup"));
