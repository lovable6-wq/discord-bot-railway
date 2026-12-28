import { PrismaClient } from "@prisma/client";
import { logger } from "../utils/logger.js";

/** Pool máximo de 10 conexiones. */
function pooledUrl(url: string | undefined) {
  if (!url) return url;
  const u = new URL(url);
  if (!u.searchParams.has("connection_limit")) u.searchParams.set("connection_limit", "10");
  return u.toString();
}

export const db = new PrismaClient({ datasourceUrl: pooledUrl(process.env.DATABASE_URL) });

export async function connectDatabase(retries = 6) {
  for (let attempt = 1; ; attempt++) {
    try {
      await db.$connect();
      return;
    } catch (error) {
      if (attempt >= retries) throw error;
      const waitMs = Math.min(30_000, 1000 * 2 ** attempt);
      logger.warn({ module: "db", event: "retry", attempt, waitMs }, "La base de datos no responde; reintentando");
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}

export async function databaseAlive() {
  try {
    await db.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}
