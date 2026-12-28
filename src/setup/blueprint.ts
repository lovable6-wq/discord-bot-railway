/** Qué roles y canales debe tener el servidor. */
import { PermissionFlagsBits as P } from "discord.js";

export type RoleKey =
  | "admin"
  | "mod"
  | "staff"
  | "promotor"
  | "booster"
  | "top"
  | "elite"
  | "pro"
  | "activo"
  | "novato"
  | "crecedores"
  | "avisos"
  | "gaming"
  | "humor"
  | "baile"
  | "edits"
  | "lifestyle"
  | "miembro"
  | "verificado";

export interface RoleSpec {
  key: RoleKey;
  name: string;
  color?: number;
  hoist?: boolean;
  permissions: bigint[];
}

const MOD_PERMS = [P.ModerateMembers, P.KickMembers, P.BanMembers, P.ManageMessages, P.ManageThreads, P.ViewAuditLog];

/** De arriba abajo. Solo Admin recibe Mention Everyone. */
export const ROLES: RoleSpec[] = [
  {
    key: "admin",
    name: "ᴀᴅᴍɪɴ",
    color: 0xffffff,
    hoist: true,
    permissions: [...MOD_PERMS, P.MentionEveryone, P.ManageChannels, P.ManageRoles, P.ManageNicknames],
  },
  { key: "mod", name: "ᴍᴏᴅ", color: 0xc0c0c0, hoist: true, permissions: MOD_PERMS },
  { key: "staff", name: "sᴛᴀꜰꜰ", color: 0xa8a8a8, permissions: [] },
  { key: "promotor", name: "ᴘʀᴏᴍᴏᴛᴏʀ", permissions: [] },
  { key: "booster", name: "ʙᴏᴏsᴛᴇʀ", color: 0xe5e4e2, hoist: true, permissions: [] },
  { key: "top", name: "ᴛᴏᴘ ᴄʀᴇᴄᴇᴅᴏʀ", color: 0xdcdcdc, hoist: true, permissions: [] },
  { key: "elite", name: "ᴇʟɪᴛᴇ", permissions: [] },
  { key: "pro", name: "ᴘʀᴏ", permissions: [] },
  { key: "activo", name: "ᴀᴄᴛɪᴠᴏ", permissions: [] },
  { key: "novato", name: "ɴᴏᴠᴀᴛᴏ", permissions: [] },
  { key: "crecedores", name: "ᴄʀᴇᴄᴇᴅᴏʀᴇs", permissions: [] },
  { key: "avisos", name: "ᴀᴠɪsᴏs ɢᴇɴᴇʀᴀʟᴇs", permissions: [] },
  { key: "gaming", name: "ɢᴀᴍɪɴɢ", permissions: [] },
  { key: "humor", name: "ʜᴜᴍᴏʀ", permissions: [] },
  { key: "baile", name: "ʙᴀɪʟᴇ", permissions: [] },
  { key: "edits", name: "ᴇᴅɪᴛs", permissions: [] },
  { key: "lifestyle", name: "ʟɪꜰᴇsᴛʏʟᴇ", permissions: [] },
  { key: "miembro", name: "ᴍɪᴇᴍʙʀᴏ", permissions: [] },
  { key: "verificado", name: "ᴠᴇʀɪꜰɪᴄᴀᴅᴏ", permissions: [] },
];

export type Access =
  | "verify" // solo no verificados
  | "public" // lo ve todo el mundo, solo lectura
  | "readonly" // verificados, solo lectura
  | "write" // verificados, escriben
  | "boosters"
  | "staff";

export interface ChannelSpec {
  key: string;
  name: string;
  access: Access;
  slowmode?: number;
}

export const CATEGORIES: { key: string; name: string; staffOnly?: boolean; channels: ChannelSpec[] }[] = [
  {
    key: "inicio",
    name: "🖤 ── ɪɴɪᴄɪᴏ",
    channels: [
      { key: "verificar", name: "🔐・ᴠᴇʀɪꜰɪᴄᴀʀ", access: "verify" },
      { key: "info", name: "📜・ɪɴꜰᴏ", access: "public" },
      { key: "anuncios", name: "📢・ᴀɴᴜɴᴄɪᴏs", access: "readonly" },
    ],
  },
  { key: "comunidad", name: "💬 ── ᴄᴏᴍᴜɴɪᴅᴀᴅ", channels: [{ key: "chat", name: "💬・ᴄʜᴀᴛ", access: "write" }] },
  {
    key: "tiktok",
    name: "🎬 ── ᴛɪᴋᴛᴏᴋ",
    channels: [
      { key: "subir", name: "📤・sᴜʙɪʀ", access: "write", slowmode: 120 },
      { key: "videos", name: "🎞️・ᴠɪᴅᴇᴏs", access: "readonly" },
      { key: "destacados", name: "⭐・ᴅᴇsᴛᴀᴄᴀᴅᴏs", access: "readonly" },
    ],
  },
  {
    key: "centro",
    name: "🧭 ── ᴄᴇɴᴛʀᴏ",
    channels: [
      { key: "panel", name: "✨・ᴘᴀɴᴇʟ", access: "readonly" },
      { key: "ayuda", name: "🎫・ᴀʏᴜᴅᴀ", access: "readonly" },
    ],
  },
  {
    key: "boosters",
    name: "💎 ── ʙᴏᴏsᴛᴇʀs",
    channels: [{ key: "boosters", name: "💎・ʙᴏᴏsᴛᴇʀs", access: "boosters" }],
  },
  {
    key: "staff",
    name: "🛡️ ── sᴛᴀꜰꜰ",
    staffOnly: true,
    channels: [
      { key: "control", name: "🎛️・ᴄᴏɴᴛʀᴏʟ", access: "staff" },
      { key: "logs", name: "📋・ʟᴏɢs", access: "staff" },
      { key: "seguridad", name: "🚨・sᴇɢᴜʀɪᴅᴀᴅ", access: "staff" },
    ],
  },
];

export interface Overwrite {
  id: string;
  allow: bigint[];
  deny: bigint[];
}

export function overwritesFor(
  access: Access,
  everyoneId: string,
  roles: Partial<Record<RoleKey, string>>,
): Overwrite[] {
  const team = [roles.admin, roles.mod, roles.staff].filter((id): id is string => Boolean(id));
  const read = [P.ViewChannel, P.ReadMessageHistory];
  const post = [P.SendMessages, P.CreatePublicThreads, P.CreatePrivateThreads];
  const hidden: Overwrite = { id: everyoneId, allow: [], deny: [P.ViewChannel, P.MentionEveryone] };
  const teamRead: Overwrite[] = team.map((id) => ({ id, allow: [...read, P.SendMessages], deny: [] }));
  const role = (id: string | undefined, allow: bigint[], deny: bigint[] = []): Overwrite[] =>
    id ? [{ id, allow, deny }] : [];

  switch (access) {
    case "verify":
      return [
        { id: everyoneId, allow: read, deny: [...post, P.MentionEveryone] },
        ...role(roles.verificado, [], [P.ViewChannel]),
        ...teamRead,
      ];
    case "public":
      return [{ id: everyoneId, allow: read, deny: [...post, P.MentionEveryone] }, ...teamRead];
    case "readonly":
      return [hidden, ...role(roles.verificado, [...read, P.SendMessagesInThreads], post), ...teamRead];
    case "write":
      return [hidden, ...role(roles.verificado, [...read, P.SendMessages]), ...teamRead];
    case "boosters":
      return [hidden, ...role(roles.booster, [...read, P.SendMessages]), ...teamRead];
    case "staff":
      return [hidden, ...teamRead];
  }
}
