import { ApplicationFlagsBitField, GatewayIntentBits, REST, Routes } from "discord.js";

/** Intenciones privilegiadas activadas en el Developer Portal. */
export const intentState = { members: false, content: false };

export async function detectIntents(token: string): Promise<GatewayIntentBits[]> {
  const app = (await new REST().setToken(token).get(Routes.currentApplication())) as { flags?: number };
  const flags = new ApplicationFlagsBitField(app.flags ?? 0);
  intentState.members = flags.any(["GatewayGuildMembers", "GatewayGuildMembersLimited"]);
  intentState.content = flags.any(["GatewayMessageContent", "GatewayMessageContentLimited"]);
  return [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildModeration,
    ...(intentState.members ? [GatewayIntentBits.GuildMembers] : []),
    ...(intentState.content ? [GatewayIntentBits.MessageContent] : []),
  ];
}
