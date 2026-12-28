/** Registra los slash commands solo si cambiaron. Con `npm run register` se fuerza. */
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { REST, Routes } from "discord.js";
import { loadEnv, type Env } from "../config/env.js";
import { db } from "../db/client.js";
import { logger } from "../utils/logger.js";
import { COMMANDS } from "./definitions.js";

export async function registerCommands(env: Env, clientId: string, force = false) {
  const key = `commands:${clientId}:${env.GUILD_ID}`;
  const hash = createHash("sha256").update(JSON.stringify(COMMANDS)).digest("hex");
  if (!force && (await db.appState.findUnique({ where: { key } }))?.value === hash) return false;
  await new REST()
    .setToken(env.DISCORD_TOKEN)
    .put(Routes.applicationGuildCommands(clientId, env.GUILD_ID), { body: COMMANDS });
  await db.appState.upsert({ where: { key }, create: { key, value: hash }, update: { value: hash } });
  logger.info({ module: "commands", event: "registered", count: COMMANDS.length }, "Comandos registrados");
  return true;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const env = loadEnv();
  const clientId = env.CLIENT_ID ?? Buffer.from(env.DISCORD_TOKEN.split(".")[0]!, "base64").toString();
  await registerCommands(env, clientId, true);
  await db.$disconnect();
}
