export interface Env {
  discordToken: string;
  clientId?: string;
  guildId?: string;
  databaseUrl: string;
  nodeEnv: string;
  logLevel: string;
  timezone: string;
  ownerIds: string[];
  configRoleId?: string;
  port: number;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const missing = ["DISCORD_TOKEN", "DATABASE_URL"].filter((key) => !source[key]?.trim());
  if (missing.length) {
    throw new Error(`Faltan variables de entorno: ${missing.join(", ")}. Añádelas en Railway > Variables.`);
  }
  return {
    discordToken: source.DISCORD_TOKEN!.trim(),
    clientId: source.DISCORD_CLIENT_ID?.trim() || undefined,
    guildId: source.DISCORD_GUILD_ID?.trim() || undefined,
    databaseUrl: source.DATABASE_URL!.trim(),
    nodeEnv: source.NODE_ENV ?? "production",
    logLevel: source.LOG_LEVEL || "info",
    timezone: source.TIMEZONE || "America/Mexico_City",
    ownerIds: (source.OWNER_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    configRoleId: source.CONFIG_ROLE_ID?.trim() || undefined,
    port: Number(source.PORT ?? 8080),
  };
}
