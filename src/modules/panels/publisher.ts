import { EmbedBuilder, type BaseMessageOptions, type Guild, type Message } from "discord.js";
import { findChannel } from "../../bot/context.js";
import { db } from "../../database/client.js";
import { BRAND, button, embed, row, rows } from "../../utils/ui.js";
import { getTutorial, withChannelLinks, type TutorialKey } from "../tutorials/content.js";
import { statusEmbed } from "../maintenance/status.js";
import { boosterPanel, boosterPromoPanel } from "../boosters/ui.js";
import { ticketPanel } from "../tickets/ui.js";

export const NAV_BUTTONS = () =>
  rows(
    button("tut:show:como-funciona", "Empezar", "Primary"),
    button("tut:show:tutorial-publicar", "Cómo publicar"),
    button("tut:roles", "Cómo funcionan los roles"),
    button("tut:show:tutorial-boosters", "Cómo funcionan los Booster"),
    button("tut:show:tutorial-recompensas", "Cómo ganar puntos"),
    button("tut:show:tutorial-tickets", "Cómo contactar al staff"),
    button("tut:show:tutorial-apoyar", "Cómo apoyar"),
  );

async function tutorialPayload(guildId: string, key: TutorialKey, components: BaseMessageOptions["components"] = []): Promise<BaseMessageOptions> {
  const t = await getTutorial(guildId, key);
  return { embeds: [embed(t.title, await withChannelLinks(guildId, t.body))], components };
}

type Builder = (guild: Guild) => Promise<BaseMessageOptions>;
const simple = (title: string, body: string, components: BaseMessageOptions["components"]): Builder => async (guild) => ({
  embeds: [embed(title, await withChannelLinks(guild.id, body))],
  components,
});

export const PANELS: Record<string, { channel: string; build: Builder }> = {
  welcome: { channel: "bienvenida", build: (g) => tutorialPayload(g.id, "bienvenida", NAV_BUTTONS()) },
  rules: { channel: "reglas", build: (g) => tutorialPayload(g.id, "reglas") },
  guide: { channel: "como-funciona", build: (g) => tutorialPayload(g.id, "como-funciona", NAV_BUTTONS()) },
  "guide-support": { channel: "como-funciona", build: (g) => tutorialPayload(g.id, "tutorial-apoyar") },
  "guide-publish": { channel: "tutorial-promocionar", build: (g) => tutorialPayload(g.id, "tutorial-publicar") },
  faq: { channel: "preguntas-frecuentes", build: (g) => tutorialPayload(g.id, "faq", NAV_BUTTONS()) },
  status: { channel: "estado-del-servidor", build: async (g) => ({ embeds: [await statusEmbed(g)] }) },
  verify: {
    channel: "verificacion",
    build: simple("✅ Verificación", "Al verificarte confirmas que has leído las <#reglas>. Después podrás ver la comunidad y publicar.", [row(button("roles:verify", "Verificarme", "Success"))]),
  },
  roles: {
    channel: "panel-de-roles",
    build: simple("🎭 Panel de roles", "Gestiona tus roles. Pulsa otra vez para quitar uno.", rows(
      button("roles:toggle:promoter", "Obtener rol Promotor", "Primary"),
      button("roles:toggle:notify-tiktok", "Obtener Avisos TikTok"),
      button("roles:toggle:notify-general", "Obtener Avisos generales"),
      button("roles:booster", "Consultar rol Booster"),
      button("roles:clear", "Quitar notificaciones", "Danger"),
      button("roles:mine", "Consultar mis roles"),
    )),
  },
  notifications: {
    channel: "panel-de-notificaciones",
    build: simple("🔔 Notificaciones", "Elige solo los avisos que quieras recibir.", [row(
      button("roles:toggle:notify-tiktok", "Avisos TikTok", "Primary"),
      button("roles:toggle:notify-general", "Avisos generales", "Primary"),
      button("roles:clear", "Quitar notificaciones", "Danger"),
    )]),
  },
  promotions: {
    channel: "panel-de-promociones",
    build: simple("🚀 Promociones", "Envía vídeos, consulta tus límites o solicita un destacado.", rows(
      button("promo:submit", "Enviar enlace", "Primary"),
      button("promo:mine", "Mis publicaciones"),
      button("promo:featured", "Solicitar destacado"),
      button("promo:profile", "Mi perfil de TikTok"),
    )),
  },
  upload: {
    channel: "subir-tiktok",
    build: simple("📤 Sube tu TikTok", "Pega aquí el enlace de tu vídeo o usa el botón. Se publicará en <#videos-publicados>.", [row(button("promo:submit", "Enviar enlace", "Primary"), button("promo:mine", "Mi cupo"))]),
  },
  rewards: {
    channel: "panel-de-recompensas",
    build: simple("🏆 Recompensas", "Cierre semanal: lunes 00:00. Las contribuciones las valida el staff.", rows(
      button("rew:contribute", "Registrar contribución", "Primary"),
      button("rew:ranking", "Clasificación semanal"),
      button("rew:profile", "Mi perfil de puntos"),
      button("rew:history", "Mi historial"),
      button("rew:prizes", "Historial de premios"),
      button("rew:claim", "Reclamar premio", "Success"),
    )),
  },
  control: {
    channel: "panel-de-configuracion",
    build: simple("🎛️ GROWTH CONTROL CENTER", "Administración del bot. Solo para administradores autorizados.", [row(button("ctl:open", "Abrir Growth Control", "Primary"))]),
  },
  boosters: { channel: "beneficios-booster", build: (g) => boosterPanel(g.id) },
  "booster-promos": { channel: "promociones-booster", build: (g) => boosterPromoPanel(g.id) },
  tickets: { channel: "crear-ticket", build: async () => ticketPanel() },
};

const marker = (key: string) => `${BRAND} • panel:${key}`;

/** Crea o actualiza un panel. Nunca publica un segundo mensaje si el anterior sigue existiendo. */
export async function publishPanel(guild: Guild, key: string): Promise<"created" | "updated" | "skipped"> {
  const panel = PANELS[key];
  if (!panel) return "skipped";
  const channel = await findChannel(guild, panel.channel);
  if (!channel || !("send" in channel)) return "skipped";
  const payload = await panel.build(guild);
  const first = payload.embeds?.[0];
  if (first instanceof EmbedBuilder) first.setFooter({ text: marker(key) });

  const saved = await db.panelMessage.findUnique({ where: { guildId_key: { guildId: guild.id, key } } });
  let message: Message | null = null;
  if (saved?.channelId === channel.id) message = await channel.messages.fetch(saved.messageId).catch(() => null);
  if (!message) {
    const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
    message = recent?.find((m) => m.author.id === guild.client.user.id && m.embeds[0]?.footer?.text === marker(key)) ?? null;
  }
  const action = message ? "updated" : "created";
  message = message ? await message.edit(payload) : await channel.send(payload);
  await db.panelMessage.upsert({
    where: { guildId_key: { guildId: guild.id, key } },
    create: { guildId: guild.id, key, channelId: channel.id, messageId: message.id },
    update: { channelId: channel.id, messageId: message.id },
  });
  return action;
}

export async function publishAllPanels(guild: Guild): Promise<{ created: number; updated: number; errors: string[] }> {
  const result = { created: 0, updated: 0, errors: [] as string[] };
  for (const key of Object.keys(PANELS)) {
    try {
      const action = await publishPanel(guild, key);
      if (action !== "skipped") result[action]++;
    } catch (error) {
      result.errors.push(`Panel ${key}: ${error instanceof Error ? error.message : error}`);
    }
  }
  return result;
}
