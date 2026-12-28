import type { Guild, GuildMember, GuildTextBasedChannel, Role } from "discord.js";
import { db } from "../database/client.js";
import { getSettings } from "../services/settings.js";
import { UserError } from "../utils/errors.js";

let ownerIds: string[] = [];
export const setOwnerIds = (ids: string[]) => {
  ownerIds = ids;
};

let configRoleId: string | undefined;
/** Si se define, solo ese rol (y el propietario) puede configurar el bot. */
export const setConfigRole = (id: string | undefined) => {
  configRoleId = id;
};

export type Level = "member" | "staff" | "approver" | "admin";

export async function roleId(guildId: string, key: string): Promise<string | undefined> {
  return (await db.roleConfig.findUnique({ where: { guildId_key: { guildId, key } } }))?.roleId;
}

export async function channelId(guildId: string, key: string): Promise<string | undefined> {
  return (await db.channelConfig.findUnique({ where: { guildId_key: { guildId, key } } }))?.channelId;
}

export async function findChannel(guild: Guild, key: string): Promise<GuildTextBasedChannel | null> {
  const id = await channelId(guild.id, key);
  if (!id) return null;
  const channel = await guild.channels.fetch(id).catch(() => null);
  return channel?.isTextBased() ? channel : null;
}

export async function requireChannel(guild: Guild, key: string): Promise<GuildTextBasedChannel> {
  const channel = await findChannel(guild, key);
  if (!channel) throw new UserError(`No encuentro el canal #${key}. Ejecuta /sync o revisa Growth Control → Canales.`);
  return channel;
}

export async function findRole(guild: Guild, key: string): Promise<Role | null> {
  const id = await roleId(guild.id, key);
  return id ? await guild.roles.fetch(id).catch(() => null) : null;
}

export function isOwner(member: GuildMember): boolean {
  if (ownerIds.includes(member.id) || member.id === member.guild.ownerId) return true;
  return configRoleId ? member.roles.cache.has(configRoleId) : member.permissions.has("Administrator");
}

export async function hasLevel(member: GuildMember, level: Level): Promise<boolean> {
  if (level === "member" || isOwner(member)) return true;
  const rows = await db.roleConfig.findMany({ where: { guildId: member.guild.id, key: { in: ["admin", "moderator", "staff"] } } });
  const has = (key: string) => rows.some((r) => r.key === key && member.roles.cache.has(r.roleId));
  if (has("admin") && !(configRoleId && level === "admin")) return true;
  if (level === "staff") return has("admin") || has("moderator") || has("staff");
  if (level === "approver") {
    const { mentions } = await getSettings(member.guild.id);
    return mentions.approverRoleIds.some((id) => member.roles.cache.has(id));
  }
  return false;
}

export async function requireLevel(member: GuildMember, level: Level): Promise<void> {
  if (!(await hasLevel(member, level))) {
    const who = { member: "miembros", staff: "el equipo (Staff)", approver: "quienes aprueban menciones", admin: "administradores autorizados" }[level];
    throw new UserError(`Esta acción es solo para ${who}.`);
  }
}
