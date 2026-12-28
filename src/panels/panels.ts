/** Paneles fijos. Solo se muestran botones de funciones que ya existen. */
import {
  ActionRowBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  type BaseMessageOptions,
  type Guild,
} from "discord.js";
import { BRAND, COLORS, TIKTOK_NOTICE } from "../config/constants.js";
import { db } from "../db/client.js";
import { button, embed, row } from "../utils/ui.js";

export function verifyPanel(): BaseMessageOptions {
  return {
    embeds: [
      embed(
        `${BRAND} · ᴠᴇʀɪꜰɪᴄᴀᴄɪᴏ́ɴ`,
        "Bienvenido. Aquí los creadores de TikTok se apoyan.\nPulsa el botón para entrar.",
        COLORS.accent,
      ),
    ],
    components: [row(button("verify:start", "✅ Verificarme", ButtonStyle.Primary))],
  };
}

export function infoPanel(): BaseMessageOptions {
  return {
    embeds: [
      embed(
        `${BRAND} · ʀᴇɢʟᴀs`,
        [
          "1. Respeto: sin insultos, acoso ni discriminación.",
          "2. Sin spam, invitaciones ni enlaces engañosos.",
          "3. No pidas ni compartas datos personales.",
          "4. Apoya de forma honesta: nada de bots ni cuentas falsas.",
          `\n⚠️ ${TIKTOK_NOTICE}`,
        ].join("\n"),
      ),
    ],
  };
}

export function memberPanel(): BaseMessageOptions {
  return {
    embeds: [embed(`${BRAND} · ᴘᴀɴᴇʟ`, "Elige qué avisos quieres recibir o pide ayuda.", COLORS.accent)],
    components: [row(button("panel:alerts", "🔔 Mis avisos", ButtonStyle.Primary), button("panel:help", "❔ Ayuda"))],
  };
}

export async function controlPanel(guild: Guild): Promise<BaseMessageOptions> {
  const [verified, pending, config] = await Promise.all([
    db.member.count({ where: { guildId: guild.id, verifiedAt: { not: null } } }),
    db.member.count({ where: { guildId: guild.id, reviewStatus: "pending" } }),
    db.guildConfig.findUnique({ where: { guildId: guild.id } }),
  ]);
  const synced = config?.setupAt ? `<t:${Math.floor(config.setupAt.getTime() / 1000)}:R>` : "nunca";
  const menu = new StringSelectMenuBuilder()
    .setCustomId("control:menu")
    .setPlaceholder("Elige una opción")
    .addOptions(
      { label: "Reparar servidor", value: "repair", description: "Crea lo que falte sin borrar nada" },
      { label: "Verificación", value: "verification", description: "Expulsión de no verificados" },
      { label: "Actualizar resumen", value: "refresh" },
    );
  return {
    embeds: [
      embed(
        "𝐍𝐎𝐗 𝐂𝐎𝐍𝐓𝐑𝐎𝐋",
        [
          `Miembros: **${guild.memberCount}** · Verificados: **${verified}** · Boosters: **${guild.premiumSubscriptionCount ?? 0}**`,
          `Revisiones pendientes: **${pending}** · Expulsión a las 24 h: **${config?.unverifiedKick ? "activada" : "desactivada"}**`,
          `Última sincronización: ${synced}`,
        ].join("\n"),
      ),
    ],
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
  };
}
