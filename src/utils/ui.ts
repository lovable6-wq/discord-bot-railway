import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, LabelBuilder, ModalBuilder,
  StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, MessageFlags,
  type MessageActionRowComponentBuilder,
} from "discord.js";

export const BRAND = "TikTok Growth";
export const COLORS = { brand: 0xfe2c55, ok: 0x2ecc71, error: 0xe74c3c, warn: 0xf1c40f, info: 0x25f4ee };

export function embed(title: string, description?: string, color = COLORS.brand): EmbedBuilder {
  const result = new EmbedBuilder().setTitle(title).setColor(color).setFooter({ text: BRAND });
  if (description) result.setDescription(description.slice(0, 4096));
  return result;
}

export const EPHEMERAL = MessageFlags.Ephemeral;
export const ok = (text: string) => ({ embeds: [embed("✅ Listo", text, COLORS.ok)], components: [] });
export const fail = (text: string) => ({ embeds: [embed("❌ No se pudo completar", text, COLORS.error)], components: [] });

export type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;

export function button(id: string, label: string, style: keyof typeof ButtonStyle = "Secondary", disabled = false) {
  return new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle[style]).setDisabled(disabled);
}

export const linkButton = (url: string, label: string) => new ButtonBuilder().setURL(url).setLabel(label).setStyle(ButtonStyle.Link);

/** Reparte componentes en filas de 5 (máximo 5 filas por mensaje). */
export function rows(...items: MessageActionRowComponentBuilder[]): Row[] {
  const result: Row[] = [];
  for (let i = 0; i < items.length; i += 5) {
    result.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(items.slice(i, i + 5)));
  }
  return result;
}

export const row = (...items: MessageActionRowComponentBuilder[]) =>
  new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(items);

export function select(id: string, placeholder: string, options: { label: string; value: string; description?: string; default?: boolean }[], multiple = false) {
  const menu = new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).addOptions(options.slice(0, 25));
  if (multiple) menu.setMinValues(0).setMaxValues(Math.min(options.length, 25));
  return menu;
}

export interface Field {
  id: string;
  label: string;
  value?: string;
  long?: boolean;
  required?: boolean;
  max?: number;
  placeholder?: string;
}

export function modal(id: string, title: string, fields: Field[]): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(id)
    .setTitle(title.slice(0, 45))
    .addLabelComponents(
      fields.map((f) => {
        const input = new TextInputBuilder()
          .setCustomId(f.id)
          .setStyle(f.long ? TextInputStyle.Paragraph : TextInputStyle.Short)
          .setRequired(f.required ?? true)
          .setMaxLength(f.max ?? (f.long ? 1500 : 200));
        if (f.value) input.setValue(f.value);
        if (f.placeholder) input.setPlaceholder(f.placeholder);
        return new LabelBuilder().setLabel(f.label.slice(0, 45)).setTextInputComponent(input);
      }),
    );
}
