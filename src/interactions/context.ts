import type { Guild, GuildMember } from "discord.js";
import type { Env } from "../config/env.js";
import { resourceId } from "../db/resources.js";
import { controlPanel } from "../panels/panels.js";
import { publishPanel } from "../setup/runner.js";
import { levelOf } from "../utils/permissions.js";
import { logger } from "../utils/logger.js";

export function createContext(env: Env) {
  const timers = new Map<string, NodeJS.Timeout>();
  return {
    env,
    async levelOf(member: GuildMember) {
      const guildId = member.guild.id;
      return levelOf(
        { id: member.id, roleIds: [...member.roles.cache.keys()] },
        {
          guildOwnerId: member.guild.ownerId,
          ownerIds: env.ownerIds,
          ownerRoleId: env.OWNER_ROLE_ID,
          adminRoleId: await resourceId(guildId, "role:admin"),
          modRoleId: await resourceId(guildId, "role:mod"),
        },
      );
    },
    /** Actualiza NOX CONTROL agrupando cambios seguidos. */
    refreshControl(guild: Guild) {
      clearTimeout(timers.get(guild.id));
      timers.set(
        guild.id,
        setTimeout(async () => {
          try {
            const channelId = await resourceId(guild.id, "channel:control");
            if (channelId) await publishPanel(guild, channelId, "panel:control", await controlPanel(guild));
          } catch (error) {
            logger.warn(
              { module: "panels", event: "refresh_failed", guildId: guild.id, err: error },
              "No pude actualizar NOX CONTROL",
            );
          }
        }, 3000),
      );
    },
  };
}

export type Context = ReturnType<typeof createContext>;
