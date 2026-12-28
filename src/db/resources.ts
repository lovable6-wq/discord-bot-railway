import { db } from "./client.js";

export async function loadResources(guildId: string) {
  const rows = await db.resource.findMany({ where: { guildId } });
  return new Map(rows.map((r) => [r.key, { discordId: r.discordId, hash: r.hash }]));
}

export async function saveResource(guildId: string, key: string, discordId: string, hash: string | null = null) {
  await db.resource.upsert({
    where: { guildId_key: { guildId, key } },
    create: { guildId, key, discordId, hash },
    update: { discordId, hash },
  });
}

export async function resourceId(guildId: string, key: string) {
  return (await db.resource.findUnique({ where: { guildId_key: { guildId, key } } }))?.discordId;
}
