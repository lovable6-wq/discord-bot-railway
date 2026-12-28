import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from "discord.js";
import { COLORS, FOOTER } from "../config/constants.js";

export function embed(title: string, description: string, color: number = COLORS.base) {
  return new EmbedBuilder().setColor(color).setTitle(title).setDescription(description).setFooter({ text: FOOTER });
}

export function button(customId: string, label: string, style = ButtonStyle.Secondary) {
  return new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(style);
}

export const row = (...buttons: ButtonBuilder[]) => new ActionRowBuilder<ButtonBuilder>().addComponents(buttons);
