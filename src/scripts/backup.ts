import { mkdir, writeFile } from "node:fs/promises";
import { db } from "../database/client.js";
import { createBackup } from "../modules/maintenance/backup.js";

await mkdir("backups", { recursive: true });
const path = `backups/growth-${new Date().toISOString().replace(/[:.]/g, "-")}.json.gz`;
await writeFile(path, await createBackup());
console.log(`Respaldo creado: ${path}`);
await db.$disconnect();
