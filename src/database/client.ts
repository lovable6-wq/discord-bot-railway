import { Prisma, PrismaClient } from "@prisma/client";
import { logger } from "../utils/logger.js";

export const db = new PrismaClient();

export type Tx = Prisma.TransactionClient;

export async function connectDatabase(attempts = 10): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await db.$connect();
      await db.$queryRaw`SELECT 1`;
      return;
    } catch (error) {
      if (attempt >= attempts) throw error;
      logger.warn({ attempt }, "PostgreSQL no disponible, reintentando");
      await new Promise((resolve) => setTimeout(resolve, Math.min(attempt * 2000, 15000)));
    }
  }
}

export async function databaseOk(): Promise<boolean> {
  try {
    await db.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

const queues = new Map<string, Promise<unknown>>();

/** Ejecuta en orden las tareas con la misma clave, sin ocupar conexiones mientras esperan. */
export function mutex<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(fn, fn);
  const tail: Promise<void> = run.then(
    () => {},
    () => {},
  ).then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
  queues.set(key, tail);
  return run;
}

/**
 * Transacción con bloqueo consultivo de PostgreSQL. En el proceso se ejecutan de
 * una en una para que las consultas auxiliares nunca agoten el grupo de conexiones.
 */
export function withLock<T>(key: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return mutex("transaction", () =>
    db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
        return fn(tx);
      },
      { maxWait: 10000, timeout: 20000 },
    ),
  );
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}
