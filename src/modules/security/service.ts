import { db } from "../../database/client.js";
import { audit } from "../../services/audit.js";

export const LEVELS = { NORMAL: "Normal", CAUTION: "Precaución", ALERT: "Alerta", EMERGENCY: "Emergencia" } as const;
export type SecurityLevel = keyof typeof LEVELS;
const ORDER = Object.keys(LEVELS) as SecurityLevel[];

export async function getLevel(guildId: string): Promise<SecurityLevel> {
  return ((await db.serverSettings.findUnique({ where: { guildId } }))?.securityLevel as SecurityLevel) ?? "NORMAL";
}

export async function setLevel(guildId: string, level: SecurityLevel, actorId: string | null, reason: string): Promise<void> {
  await db.serverSettings.upsert({
    where: { guildId },
    create: { guildId, data: {}, securityLevel: level, securitySince: new Date() },
    update: { securityLevel: level, securitySince: new Date() },
  });
  await audit({ guildId, actorId, action: `Nivel de seguridad: ${LEVELS[level]}`, context: { motivo: reason }, channel: "alertas-seguridad" });
}

/** Sube de nivel automáticamente, nunca más allá de Alerta: Emergencia la decide una persona. */
export async function escalate(guildId: string, to: "CAUTION" | "ALERT", reason: string): Promise<boolean> {
  const current = await getLevel(guildId);
  if (ORDER.indexOf(current) >= ORDER.indexOf(to)) return false;
  await setLevel(guildId, to, null, reason);
  return true;
}

export async function recordEvent(input: { guildId: string; type: string; severity: string; detail: string; userId?: string; refId?: string }) {
  return db.securityEvent.create({ data: input });
}

/** Precaución y Alerta vuelven a la normalidad tras 30 min sin incidentes. Emergencia solo manualmente. */
export async function decayLevels(now = new Date()): Promise<void> {
  const rows = await db.serverSettings.findMany({ where: { securityLevel: { in: ["CAUTION", "ALERT"] } } });
  for (const row of rows) {
    const cutoff = new Date(now.getTime() - 30 * 60_000);
    if (row.securitySince && row.securitySince > cutoff) continue;
    const recent = await db.securityEvent.count({ where: { guildId: row.guildId, createdAt: { gt: cutoff }, severity: { not: "low" } } });
    if (!recent) await setLevel(row.guildId, "NORMAL", null, "30 minutos sin incidentes");
  }
}
