import type { AnnouncementHistory } from "@prisma/client";
import { hasLevel, requireChannel, requireLevel, roleId } from "../../bot/context.js";
import { route, type Ctx } from "../../bot/router.js";
import { db } from "../../database/client.js";
import { UserError } from "../../utils/errors.js";
import { button, embed, modal, ok, row, rows, select } from "../../utils/ui.js";
import { getBenefit } from "../boosters/service.js";
import { ANNOUNCEMENT_TYPES, cancelDraft, createDraft, finishAnnouncement, MENTIONS, reserveAnnouncement, revertAnnouncement, setMention, type AnnouncementType, type Mention } from "./service.js";

function preview(draft: AnnouncementHistory) {
  return {
    embeds: [
      embed("Vista previa · requiere confirmación", `Se publicará en **#${draft.channelKey}** con **${MENTIONS[draft.mention as Mention]}**.`),
      embed(draft.title, draft.body),
    ],
    components: [
      row(select(`ann:mention:${draft.id}`, "Mención", Object.entries(MENTIONS).map(([value, label]) => ({ value, label, default: value === draft.mention })))),
      row(button(`ann:publish:${draft.id}`, "Publicar", "Success"), button(`ann:cancel:${draft.id}`, "Cancelar", "Danger")),
    ],
  };
}

async function mentionContent(ctx: Ctx, mention: Mention) {
  const none = { content: undefined, allowedMentions: { parse: [] as ("everyone")[], roles: [] as string[] } };
  if (mention === "NONE") return none;
  if (mention === "EVERYONE") return { content: "@everyone", allowedMentions: { parse: ["everyone" as const], roles: [] } };
  if (mention === "BOOSTER" && !(await getBenefit(ctx.guild.id, "announcements")).enabled) throw new UserError("La participación Booster en anuncios está desactivada.");
  const key = { TIKTOK: "notify-tiktok", GENERAL: "notify-general", BOOSTER: "booster" }[mention];
  const id = await roleId(ctx.guild.id, key);
  if (!id) throw new UserError("El rol de esa mención no está configurado.");
  return { content: `<@&${id}>`, allowedMentions: { parse: [], roles: [id] } };
}

export function announcementMenu() {
  return {
    embeds: [embed("📣 Centro de anuncios", "Elige el tipo. Antes de publicar verás una vista previa.\n\n@everyone solo lo pueden aprobar administradores o aprobadores, con límite semanal.")],
    components: [
      ...rows(...Object.entries(ANNOUNCEMENT_TYPES).map(([key, t]) => button(`ann:new:${key}`, t.label))),
      row(button("ann:history", "Historial"), button("promo:propose:ADMIN", "Proponer destacado"), button("ctl:open", "Volver", "Primary")),
    ],
  };
}

export function registerAnnouncementRoutes(): void {
  route("ann:new", "staff", "modal", async ({ i, args }) => {
    if (i.isModalSubmit()) return;
    const type = ANNOUNCEMENT_TYPES[args[0] as AnnouncementType];
    await i.showModal(modal(`ann:draft:${args[0]}`, type.label, [
      { id: "title", label: "Título", max: 200 },
      { id: "body", label: "Mensaje", long: true, max: 3000 },
    ]));
  });
  route("ann:draft", "staff", "reply", async ({ i, guild, member, args, field }) => {
    const draft = await createDraft({ guildId: guild.id, type: args[0] as AnnouncementType, title: field("title"), body: field("body"), authorId: member.id });
    await i.editReply(preview(draft));
  });
  route("ann:mention", "staff", "update", async ({ i, guild, args, values }) => {
    await i.editReply(preview(await setMention(guild.id, Number(args[0]), values[0] as Mention)));
  });
  route("ann:publish", "staff", "update", async (ctx) => {
    const { i, guild, member, args } = ctx;
    const current = await db.announcementHistory.findFirst({ where: { id: Number(args[0]), guildId: guild.id } });
    if (!current) throw new UserError("No existe ese borrador.");
    if (current.mention === "EVERYONE") await requireLevel(member, "approver");
    else if (!(await hasLevel(member, "admin"))) throw new UserError("La publicación la confirma un administrador.");
    const channel = await requireChannel(guild, current.channelKey);
    if (!("send" in channel)) throw new UserError("Ese canal no admite mensajes.");
    if (current.mention === "EVERYONE" && !channel.permissionsFor(guild.members.me!)?.has("MentionEveryone")) {
      throw new UserError(`El bot no tiene el permiso «Mencionar @everyone» en #${current.channelKey}.`);
    }
    const mention = await mentionContent(ctx, current.mention as Mention);
    const reserved = await reserveAnnouncement(guild.id, current.id, member.id);
    try {
      const message = await channel.send({ ...mention, embeds: [embed(reserved.title, reserved.body)] });
      await finishAnnouncement(reserved.id, message.id, member.id);
      await i.editReply({ ...ok(`Publicado: ${message.url}`) });
    } catch (error) {
      await revertAnnouncement(reserved.id);
      throw error;
    }
  });
  route("ann:cancel", "staff", "update", async ({ i, guild, member, args }) => {
    await cancelDraft(guild.id, Number(args[0]), member.id);
    await i.editReply(ok("Anuncio cancelado. No se publicó nada."));
  });
  route("ann:history", "staff", "update", async ({ i, guild }) => {
    const list = await db.announcementHistory.findMany({ where: { guildId: guild.id }, orderBy: { id: "desc" }, take: 10 });
    const lines = list.map((a) => `**#${a.id}** ${a.title} · ${a.status} · ${MENTIONS[a.mention as Mention]} · autor <@${a.authorId}>${a.approvedById ? ` · aprobó <@${a.approvedById}>` : ""}`);
    const drafts = list.filter((a) => a.status === "DRAFT");
    await i.editReply({
      embeds: [embed("Historial de anuncios", lines.join("\n") || "Sin anuncios.")],
      components: [
        ...(drafts.length ? [row(select("ann:open", "Abrir un borrador", drafts.map((d) => ({ label: `#${d.id} ${d.title}`.slice(0, 100), value: String(d.id) }))))] : []),
        row(button("ctl:page:ann", "Volver", "Primary")),
      ],
    });
  });
  route("ann:open", "staff", "update", async ({ i, guild, values }) => {
    const draft = await db.announcementHistory.findFirst({ where: { id: Number(values[0]), guildId: guild.id, status: "DRAFT" } });
    if (!draft) throw new UserError("Ese borrador ya no existe.");
    await i.editReply(preview(draft));
  });
}
