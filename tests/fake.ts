/** Servidor de Discord simulado, con lo mínimo que usan el setup y la verificación. */
import { ChannelType, Collection, PermissionsBitField } from "discord.js";

let next = 1000;
const id = () => String(next++);

function fakeRole(data: { name: string; permissions?: bigint[] | bigint; mentionable?: boolean; position: number }) {
  const role = {
    id: id(),
    name: data.name,
    managed: false,
    mentionable: data.mentionable ?? false,
    position: data.position,
    permissions: new PermissionsBitField(data.permissions ?? 0n),
    comparePositionTo: (other: { position: number }) => role.position - other.position,
    edit: async (v: { permissions: bigint[]; mentionable: boolean }) => {
      role.permissions = new PermissionsBitField(v.permissions);
      role.mentionable = v.mentionable;
      return role;
    },
    setPermissions: async (p: PermissionsBitField) => {
      role.permissions = new PermissionsBitField(p.bitfield);
      return role;
    },
  };
  return role;
}

function fakeChannel(data: {
  name: string;
  type: ChannelType;
  parent?: string;
  rateLimitPerUser?: number;
  permissionOverwrites?: { id: string; allow: bigint[]; deny: bigint[] }[];
}) {
  const overwrites = new Collection<string, { id: string; allow: PermissionsBitField; deny: PermissionsBitField }>();
  for (const o of data.permissionOverwrites ?? []) {
    overwrites.set(o.id, { id: o.id, allow: new PermissionsBitField(o.allow), deny: new PermissionsBitField(o.deny) });
  }
  const messages = new Collection<string, { id: string; payload: unknown; edit: (p: unknown) => Promise<void> }>();
  return {
    id: id(),
    name: data.name,
    type: data.type,
    rateLimitPerUser: data.rateLimitPerUser ?? 0,
    sent: messages,
    permissionOverwrites: { cache: overwrites, edit: async () => true },
    permissionsFor: () =>
      new PermissionsBitField(overwrites.first()?.deny.has("ViewChannel") ? 0n : PermissionsBitField.Flags.ViewChannel),
    isTextBased: () => true,
    setRateLimitPerUser: async () => true,
    messages: { fetch: async (mid: string) => messages.get(mid) ?? Promise.reject(new Error("no existe")) },
    send: async (payload: unknown) => {
      const message = { id: id(), payload, edit: async (p: unknown) => void (message.payload = p) };
      messages.set(message.id, message);
      return message;
    },
  };
}

export function fakeGuild() {
  const guildId = id();
  const roles = new Collection<string, ReturnType<typeof fakeRole>>();
  const channels = new Collection<string, ReturnType<typeof fakeChannel>>();
  const rules: { name: string; triggerType: number }[] = [];
  const addRole = (data: Parameters<typeof fakeRole>[0]) => {
    const role = fakeRole(data);
    roles.set(role.id, role);
    return role;
  };
  const everyone = addRole({ name: "@everyone", position: 0, permissions: PermissionsBitField.Flags.MentionEveryone });
  const bot = addRole({ name: "bot", position: 100, permissions: PermissionsBitField.Flags.Administrator });
  return {
    id: guildId,
    name: "NOX",
    ownerId: "1",
    memberCount: 3,
    premiumSubscriptionCount: 0,
    roles: {
      cache: roles,
      everyone,
      fetch: async () => roles,
      create: async (d: { name: string; permissions: bigint[] }) => addRole({ ...d, position: 1 }),
    },
    channels: {
      cache: channels,
      fetch: async (cid?: string) => (cid ? channels.get(cid) : channels),
      create: async (d: Parameters<typeof fakeChannel>[0]) => {
        const channel = fakeChannel(d);
        channels.set(channel.id, channel);
        return channel;
      },
    },
    members: { fetchMe: async () => ({ permissions: bot.permissions, roles: { highest: bot } }) },
    autoModerationRules: {
      fetch: async () => rules,
      create: async (r: { name: string; triggerType: number }) => void rules.push(r),
    },
    fetchOwner: async () => ({ send: async () => undefined }),
    rules,
  };
}
