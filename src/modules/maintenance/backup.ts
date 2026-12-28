import { gunzipSync, gzipSync } from "node:zlib";
import { Prisma } from "@prisma/client";
import { db } from "../../database/client.js";

/** Orden respetando claves foráneas. La base no contiene secretos. */
const TABLES = [
  "User", "ServerSettings", "RoleConfig", "ChannelConfig", "Promotion", "PromotionHistory", "PromotionCooldown",
  "Booster", "BoosterBenefit", "BoosterClaim", "Ticket", "TicketMessage", "TicketTranscript", "PointsHistory",
  "WeeklyRanking", "WeeklyWinner", "Reward", "RewardClaim", "SecurityEvent", "AuditLog", "Integration",
  "ScheduledJob", "PanelMessage", "TutorialSetting", "AnnouncementHistory",
] as const;

type Delegate = { findMany: () => Promise<unknown[]>; createMany: (args: { data: unknown[]; skipDuplicates: boolean }) => Promise<{ count: number }> };
const delegate = (name: string) => (db as unknown as Record<string, Delegate>)[name[0]!.toLowerCase() + name.slice(1)]!;

export async function createBackup(): Promise<Buffer> {
  const data: Record<string, unknown[]> = {};
  for (const table of TABLES) data[table] = await delegate(table).findMany();
  return gzipSync(JSON.stringify({ version: 1, createdAt: new Date().toISOString(), data }));
}

/** Inserta lo que falte; no borra ni sobrescribe filas existentes. */
export async function restoreBackup(file: Buffer): Promise<Record<string, number>> {
  const backup = JSON.parse(gunzipSync(file).toString()) as { version: number; data: Record<string, unknown[]> };
  if (backup.version !== 1) throw new Error("Versión de respaldo no compatible");
  const restored: Record<string, number> = {};
  for (const table of TABLES) {
    const rows = backup.data[table] ?? [];
    if (!rows.length) continue;
    restored[table] = (await delegate(table).createMany({ data: rows, skipDuplicates: true })).count;
    const model = Prisma.dmmf.datamodel.models.find((m) => m.name === table)!;
    const auto = model.fields.find((f) => f.isId && f.type === "Int");
    if (auto) {
      const name = model.dbName ?? table;
      await db.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"${name}"', '${auto.name}'), COALESCE((SELECT MAX("${auto.name}") FROM "${name}"), 1))`);
    }
  }
  return restored;
}
