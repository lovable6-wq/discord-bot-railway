/** Variables de entorno validadas. Si falta una obligatoria, el bot sale con un mensaje claro. */
import { z } from "zod";

const snowflake = z.string().regex(/^\d{17,20}$/, "debe ser un ID de Discord");

const schema = z.object({
  DISCORD_TOKEN: z.string({ required_error: "falta" }).min(1, "falta"),
  DATABASE_URL: z.string({ required_error: "falta" }).url("no es una URL de PostgreSQL"),
  CLIENT_ID: snowflake.optional(),
  GUILD_ID: snowflake.default("1587227801264726029"),
  OWNER_ROLE_ID: snowflake.default("1587228112741994668"),
  OWNER_IDS: z.string().default(""),
  TZ: z.string().default("America/Mexico_City"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  NODE_ENV: z.string().default("production"),
  PORT: z.coerce.number().int().positive().default(8080),
});

export function loadEnv(source: NodeJS.ProcessEnv = process.env) {
  // Las variables vacías cuentan como ausentes; se aceptan los nombres alternativos.
  const clean = Object.fromEntries(
    Object.entries(source)
      .filter(([, v]) => v?.trim())
      .map(([k, v]) => [k, v!.trim()]),
  );
  clean.CLIENT_ID ??= clean.DISCORD_CLIENT_ID!;
  clean.GUILD_ID ??= clean.DISCORD_GUILD_ID!;
  clean.TZ ??= clean.TIMEZONE!;
  const parsed = schema.safeParse(clean);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Variables de entorno inválidas (Railway → Variables): ${problems}`);
  }
  const env = parsed.data;
  return {
    ...env,
    ownerIds: env.OWNER_IDS.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

export type Env = ReturnType<typeof loadEnv>;
