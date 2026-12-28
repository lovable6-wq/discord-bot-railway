import { AttachmentBuilder, type GuildMember, type MessageCreateOptions } from "discord.js";
import { basename } from "node:path";
import { button, embed, row } from "../../utils/ui.js";
import { withChannelLinks } from "../tutorials/content.js";
import { MEMES, welcomeCard } from "./card.js";

const pick = <T>(list: T[]): T | undefined => list[Math.floor(Math.random() * list.length)];

/** Un único mensaje en el canal: tarjeta con foto, meme y un sticker del servidor. */
export async function welcomeMessage(member: GuildMember): Promise<MessageCreateOptions> {
  const text = await withChannelLinks(
    member.guild.id,
    "📜 Lee <#reglas>\n✅ Verifícate en <#verificacion>\n🎭 Elige roles en <#panel-de-roles>\n📤 Publica en <#subir-tiktok>\n\nGuía completa en <#como-funciona>.",
  );
  const card = await welcomeCard({
    name: member.displayName,
    avatarUrl: member.displayAvatarURL({ extension: "png", size: 256 }),
    memberCount: member.guild.memberCount,
  });
  const meme = pick(MEMES)!;
  const stickers = await member.guild.stickers.fetch().catch(() => null);
  const sticker = pick([...(stickers?.values() ?? [])].filter((s) => s.available !== false));
  return {
    content: `🏮 ¡歡迎! ¡Hola ${member}, qué bueno tenerte aquí!`,
    embeds: [
      embed("Bienvenida", text).setThumbnail(member.displayAvatarURL({ size: 256 })).setImage("attachment://bienvenida.png"),
      embed("Meme de bienvenida 😂").setImage(`attachment://${basename(meme)}`),
    ],
    files: [new AttachmentBuilder(card, { name: "bienvenida.png" }), new AttachmentBuilder(meme, { name: basename(meme) })],
    components: [row(button("tut:show:como-funciona", "Empezar", "Primary"))],
    stickers: sticker ? [sticker.id] : [],
    allowedMentions: { users: [member.id] },
  };
}
