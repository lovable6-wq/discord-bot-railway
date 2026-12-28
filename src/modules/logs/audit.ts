/** Registro de acciones: base de datos, logs JSON y canal de Discord. */
import type { Guild } from "discord.js";
import type { Prisma } from "@prisma/client";
import { COLORS } from "../../config/constants.js";
import { db } from "../../db/client.js";
import { resourceId } from "../../db/resources.js";
import { logger } from "../../utils/logger.js";
import { embed } from "../../utils/ui.js";

export async function postToChannel(
  guild: Guild,
  key: "channel:logs" | "channel:seguridad",
  title: string,
  text: string,
  color = COLORS.base,
) {
  try {
    const id = await resourceId(guild.id, key);
    const channel = id ? await guild.channels.fetch(id) : null;
    if (channel?.isTextBased())
      await channel.send({ embeds: [embed(title, text.slice(0, 4000), color)], allowedMentions: { parse: [] } });
  } catch (error) {
    logger.warn(
      { module: "logs", event: "post_failed", err: error, guildId: guild.id },
      "No pude escribir en el canal de logs",
    );
  }
}

export async function audit(
  guild: Guild,
  action: string,
  data: { userId?: string; actorId?: string; detail?: Prisma.InputJsonValue; text: string },
) {
  const { text, ...fields } = data;
  logger.info({ module: "audit", event: action, guildId: guild.id, userId: fields.userId }, text);
  await db.auditLog.create({ data: { guildId: guild.id, action, ...fields } });
  await postToChannel(guild, "channel:logs", action, text);
}
