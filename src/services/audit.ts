import { db } from "../database/client.js";
import { logger } from "../utils/logger.js";

export interface AuditEntry {
  guildId: string;
  action: string;
  actorId?: string | null;
  result?: "OK" | "ERROR" | "DENIED";
  resource?: string;
  context?: Record<string, unknown>;
  /** Canal donde se refleja: logs (por defecto) o logs-staff */
  channel?: "logs" | "logs-staff" | "alertas-seguridad" | "none";
}

export type LogSink = (entry: AuditEntry & { id: number; createdAt: Date }) => Promise<void>;

let sink: LogSink | undefined;
export function setLogSink(next: LogSink): void {
  sink = next;
}

/** Nunca lanza: un fallo al registrar no debe romper la acción registrada. */
export async function audit(entry: AuditEntry): Promise<void> {
  try {
    const row = await db.auditLog.create({
      data: {
        guildId: entry.guildId,
        actorId: entry.actorId ?? null,
        action: entry.action,
        result: entry.result ?? "OK",
        resource: entry.resource,
        context: entry.context as object | undefined,
      },
    });
    logger.info({ auditId: row.id, ...entry }, entry.action);
    if (entry.channel !== "none") await sink?.({ ...entry, id: row.id, createdAt: row.createdAt });
  } catch (error) {
    logger.error({ err: error, action: entry.action }, "No se pudo registrar la auditoría");
  }
}
