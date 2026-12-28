import { db } from "../../database/client.js";
import { logger } from "../../utils/logger.js";

export interface Job {
  name: string;
  /** Devuelve la siguiente ejecución a partir de la actual */
  next: (now: Date) => Date;
  run: () => Promise<void>;
}

export const every = (seconds: number) => (now: Date) => new Date(now.getTime() + seconds * 1000);

/**
 * Las fechas viven en PostgreSQL: tras un reinicio se ejecuta lo pendiente, y el
 * bloqueo por fila evita que dos procesos ejecuten la misma tarea.
 */
export async function runDueJobs(jobs: Job[], now = new Date()): Promise<string[]> {
  const ran: string[] = [];
  for (const job of jobs) {
    await db.scheduledJob.createMany({ data: [{ name: job.name, nextRunAt: now }], skipDuplicates: true });
    const locked = await db.scheduledJob.updateMany({
      where: { name: job.name, nextRunAt: { lte: now }, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
      data: { lockedUntil: new Date(now.getTime() + 10 * 60_000) },
    });
    if (!locked.count) continue;
    try {
      await job.run();
      await db.scheduledJob.update({ where: { name: job.name }, data: { lockedUntil: null, lastRunAt: now, lastError: null, nextRunAt: job.next(now) } });
      ran.push(job.name);
    } catch (error) {
      logger.error({ err: error, job: job.name }, "Tarea fallida");
      // Reintento en cinco minutos
      await db.scheduledJob.update({ where: { name: job.name }, data: { lockedUntil: null, lastError: String(error).slice(0, 500), nextRunAt: new Date(now.getTime() + 300_000) } });
    }
  }
  return ran;
}

export function startScheduler(jobs: Job[], intervalMs = 30_000): () => void {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await runDueJobs(jobs);
    } catch (error) {
      logger.error({ err: error }, "El planificador no pudo consultar las tareas");
    } finally {
      busy = false;
    }
  };
  void tick();
  const timer = setInterval(tick, intervalMs);
  return () => clearInterval(timer);
}
