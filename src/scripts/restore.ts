import { readFile } from "node:fs/promises";
import { db } from "../database/client.js";
import { restoreBackup } from "../modules/maintenance/backup.js";

const path = process.argv[2];
if (!path) {
  console.error("Uso: npm run restore -- backups/archivo.json.gz");
  process.exit(1);
}
console.log("Filas restauradas:", await restoreBackup(await readFile(path)));
await db.$disconnect();
