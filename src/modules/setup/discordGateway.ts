import { ChannelType, OverwriteType, PermissionFlagsBits, PermissionsBitField, type Guild } from "discord.js";
import type { Perm } from "../../config/blueprint.js";
import type { GuildGateway, GwChannel, Overwrite } from "./gateway.js";

export const bits = (perms: Perm[]) => perms.map((p) => PermissionFlagsBits[p]);
const names = (field: Readonly<PermissionsBitField>) =>
  (Object.keys(PermissionFlagsBits) as Perm[]).filter((p) => field.has(PermissionFlagsBits[p], false));

export const toDiscordOverwrites = (list: Overwrite[]) =>
  list.map((o) => ({ id: o.id, type: o.type === "role" ? OverwriteType.Role : OverwriteType.Member, allow: bits(o.allow), deny: bits(o.deny) }));

export function discordGateway(guild: Guild): GuildGateway {
  const me = () => guild.members.me!;
  const convert = (c: { id: string; name: string; type: ChannelType; parentId: string | null }): GwChannel => ({
    id: c.id,
    name: c.name,
    type: c.type === ChannelType.GuildCategory ? "category" : c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement ? "text" : "other",
    parentId: c.parentId,
  });
  return {
    guildId: guild.id,
    botUserId: guild.client.user.id,
    botPermissions: () => names(me().permissions),
    botHighestPosition: () => me().roles.highest.position,
    everyonePermissions: () => names(guild.roles.everyone.permissions),
    async removeEveryonePermissions(perms) {
      const next = new PermissionsBitField(guild.roles.everyone.permissions.bitfield).remove(bits(perms));
      await guild.roles.everyone.setPermissions(next, "TikTok Growth: configuración segura de @everyone");
    },
    async roles() {
      return [...(await guild.roles.fetch()).values()].map((r) => ({ id: r.id, name: r.name, position: r.position, managed: r.managed }));
    },
    async channels() {
      return [...(await guild.channels.fetch()).values()].flatMap((c) => (c ? [convert(c)] : []));
    },
    async createRole(input) {
      const role = await guild.roles.create({
        name: input.name,
        colors: { primaryColor: input.color },
        hoist: input.hoist,
        permissions: bits(input.permissions),
        reason: "TikTok Growth: instalación",
      });
      return { id: role.id, name: role.name, position: role.position, managed: false };
    },
    async orderRoles(idsFromTop) {
      const top = me().roles.highest.position;
      if (top <= idsFromTop.length) return;
      await guild.roles.setPositions(idsFromTop.map((role, index) => ({ role, position: top - 1 - index })));
    },
    async createCategory(name) {
      return convert(await guild.channels.create({ name, type: ChannelType.GuildCategory }));
    },
    async createText(input) {
      return convert(
        await guild.channels.create({
          name: input.name,
          type: ChannelType.GuildText,
          parent: input.parentId,
          topic: input.topic,
          permissionOverwrites: toDiscordOverwrites(input.overwrites),
        }),
      );
    },
    async rename(channelId, name) {
      await guild.channels.edit(channelId, { name, reason: "TikTok Growth: decoración" });
    },
    async setOverwrites(channelId, overwrites) {
      const channel = await guild.channels.fetch(channelId);
      if (!channel || channel.isThread() || !("permissionOverwrites" in channel)) return;
      // Se editan uno a uno para no eliminar ajustes manuales de otros roles
      for (const o of overwrites) {
        const patch = Object.fromEntries([...o.allow.map((p) => [p, true]), ...o.deny.map((p) => [p, false])]);
        await channel.permissionOverwrites.edit(o.id, patch, { type: o.type === "role" ? OverwriteType.Role : OverwriteType.Member });
      }
    },
  };
}
