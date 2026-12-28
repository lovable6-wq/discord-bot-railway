import { AttachmentBuilder, ChannelType, OverwriteType, UserSelectMenuBuilder, type Guild, type Message, type TextChannel } from "discord.js";
import type { Ticket } from "@prisma/client";
import { channelId, findChannel, findRole, hasLevel } from "../../bot/context.js";
import { route, type Ctx } from "../../bot/router.js";
import { db } from "../../database/client.js";
import { audit } from "../../services/audit.js";
import { getSettings } from "../../services/settings.js";
import { UserError } from "../../utils/errors.js";
import { logger } from "../../utils/logger.js";
import { embed, modal, ok, row } from "../../utils/ui.js";
import { activeBooster, getBenefit } from "../boosters/service.js";
import { buildTranscript, claimTicket, closeTicket, discardTicket, getTicket, recordMessage, reopenTicket, reserveTicket, TICKET_CATEGORIES, type TicketCategory } from "./service.js";
import { ticketControls } from "./ui.js";

const PARTICIPANT = { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true };

async function ticketChannel(guild: Guild, ticket: Ticket): Promise<TextChannel> {
  const channel = ticket.channelId ? await guild.channels.fetch(ticket.channelId).catch(() => null) : null;
  if (channel?.type !== ChannelType.GuildText) throw new UserError("El canal del ticket ya no existe.");
  return channel;
}

export async function createTicketChannel(guild: Guild, ticket: Ticket): Promise<TextChannel> {
  const parent = await channelId(guild.id, "cat-support");
  const staff = (await Promise.all(["admin", "moderator", "staff"].map((key) => findRole(guild, key)))).filter((r) => r !== null);
  const allow = ["ViewChannel", "SendMessages", "ReadMessageHistory", "AttachFiles"] as const;
  return guild.channels.create({
    name: `${ticket.priority ? "prioridad" : "ticket"}-${ticket.id}`,
    type: ChannelType.GuildText,
    parent: parent ?? null,
    topic: `${TICKET_CATEGORIES[ticket.category as TicketCategory]} · usuario ${ticket.userId}`,
    permissionOverwrites: [
      { id: guild.id, type: OverwriteType.Role, deny: ["ViewChannel"] },
      { id: ticket.userId, type: OverwriteType.Member, allow: [...allow] },
      { id: guild.client.user.id, type: OverwriteType.Member, allow: [...allow, "ManageChannels", "EmbedLinks"] },
      ...staff.map((r) => ({ id: r.id, type: OverwriteType.Role, allow: [...allow] })),
    ],
  });
}

export async function onTicketMessage(message: Message<true>): Promise<void> {
  const ticket = await db.ticket.findFirst({ where: { channelId: message.channelId } });
  if (!ticket) return;
  const attachments = message.attachments.map((a) => a.url).join(" ");
  const content = message.content || (message.embeds[0] ? `[tarjeta] ${message.embeds[0].title ?? ""}` : "");
  await recordMessage(ticket.id, {
    id: message.id,
    authorId: message.author.id,
    authorTag: message.author.tag,
    content: `${content} ${attachments}`.trim(),
    createdAt: message.createdAt,
  });
}

async function transcriptFile(ticket: Ticket, createdBy: string) {
  return new AttachmentBuilder(Buffer.from(await buildTranscript(ticket, createdBy)), { name: `ticket-${ticket.id}.txt` });
}

async function staffTicket(ctx: Ctx): Promise<Ticket> {
  return getTicket(ctx.guild.id, Number(ctx.args[0]));
}

export function registerTicketRoutes(): void {
  route("tkt:open", "member", "reply", async ({ i, guild, member, args }) => {
    const priority = Boolean(await activeBooster(guild.id, member.id)) && (await getBenefit(guild.id, "ticketPriority")).enabled;
    const ticket = await reserveTicket(guild.id, member.id, args[0] as TicketCategory, priority);
    let channel: TextChannel;
    try {
      channel = await createTicketChannel(guild, ticket);
    } catch (error) {
      await discardTicket(ticket.id);
      throw error;
    }
    await db.ticket.update({ where: { id: ticket.id }, data: { channelId: channel.id } });
    await channel.send({
      content: `${member}`,
      allowedMentions: { users: [member.id] },
      embeds: [embed(`Ticket #${ticket.id} · ${TICKET_CATEGORIES[ticket.category as TicketCategory]}`, `Cuéntanos qué ocurre. Un miembro del equipo te atenderá.${priority ? "\n\n💎 Prioridad Booster." : ""}`)],
      components: ticketControls(ticket.id),
    });
    await audit({ guildId: guild.id, actorId: member.id, action: "Ticket creado", resource: `ticket:${ticket.id}`, channel: "logs-staff" });
    const inbox = await findChannel(guild, "tickets-staff");
    if (inbox && "send" in inbox) await inbox.send({ embeds: [embed("Nuevo ticket", `${channel} · ${TICKET_CATEGORIES[ticket.category as TicketCategory]} · <@${member.id}>${priority ? " · **prioridad**" : ""}`)] });
    if ((await getSettings(guild.id)).notifications.dmOnTicket) await member.send({ embeds: [embed("Ticket abierto", `Tu ticket #${ticket.id} en ${guild.name}: ${channel}`)] }).catch(() => {});
    await i.editReply(ok(`Abrí tu ticket: ${channel}`));
  });

  route("tkt:claim", "staff", "reply", async (ctx) => {
    await claimTicket(ctx.guild.id, Number(ctx.args[0]), ctx.member.id);
    const channel = await ticketChannel(ctx.guild, await staffTicket(ctx));
    await channel.send({ embeds: [embed("Ticket atendido", `${ctx.member} se encarga de este caso.`)] });
    await ctx.i.editReply(ok("Ticket reclamado."));
  });

  for (const action of ["add", "remove"] as const) {
    route(`tkt:${action}`, "staff", "reply", async (ctx) => {
      const ticket = await staffTicket(ctx);
      const menu = new UserSelectMenuBuilder().setCustomId(`tkt:do${action}:${ticket.id}`).setPlaceholder("Elige a la persona");
      await ctx.i.editReply({ content: action === "add" ? "¿A quién añado?" : "¿A quién quito?", components: [row(menu)] });
    });
  }
  route("tkt:doadd", "staff", "update", async (ctx) => {
    const ticket = await staffTicket(ctx);
    const channel = await ticketChannel(ctx.guild, ticket);
    const target = ctx.values[0]!;
    await channel.permissionOverwrites.edit(target, PARTICIPANT, { type: OverwriteType.Member });
    await audit({ guildId: ctx.guild.id, actorId: ctx.member.id, action: "Miembro añadido a ticket", resource: `ticket:${ticket.id}`, context: { userId: target }, channel: "logs-staff" });
    await ctx.i.editReply({ content: `<@${target}> ya puede ver el ticket.`, components: [] });
  });
  route("tkt:doremove", "staff", "update", async (ctx) => {
    const ticket = await staffTicket(ctx);
    const channel = await ticketChannel(ctx.guild, ticket);
    const target = ctx.values[0]!;
    if (target === ticket.userId || target === ctx.guild.client.user.id) throw new UserError("No se puede quitar al autor ni al bot.");
    if (!channel.permissionOverwrites.cache.has(target)) throw new UserError("Esa persona no fue añadida al ticket.");
    await channel.permissionOverwrites.delete(target);
    await audit({ guildId: ctx.guild.id, actorId: ctx.member.id, action: "Miembro quitado de ticket", resource: `ticket:${ticket.id}`, context: { userId: target }, channel: "logs-staff" });
    await ctx.i.editReply({ content: `<@${target}> ya no tiene acceso.`, components: [] });
  });

  // El autor o el staff pueden cerrar
  const authorOrStaff = async (ctx: Ctx) => {
    const ticket = await staffTicket(ctx);
    if (ticket.userId !== ctx.member.id && !(await hasLevel(ctx.member, "staff"))) throw new UserError("Solo el autor o el equipo pueden hacer esto.");
    return ticket;
  };
  route("tkt:close", "member", "modal", async (ctx) => {
    if (ctx.i.isModalSubmit()) return;
    const ticket = await authorOrStaff(ctx);
    await ctx.i.showModal(modal(`tkt:doclose:${ticket.id}`, "Cerrar ticket", [{ id: "reason", label: "Motivo del cierre", long: true, max: 500 }]));
  });
  route("tkt:doclose", "member", "reply", async (ctx) => {
    await authorOrStaff(ctx);
    const ticket = await closeTicket(ctx.guild.id, Number(ctx.args[0]), ctx.member.id, ctx.field("reason"));
    const channel = await ticketChannel(ctx.guild, ticket);
    await channel.permissionOverwrites.edit(ticket.userId, { SendMessages: false }, { type: OverwriteType.Member });
    await channel.send({ embeds: [embed("Ticket cerrado", `Cerrado por ${ctx.member}.\n**Motivo:** ${ticket.closeReason}`)] });
    const inbox = await findChannel(ctx.guild, "tickets-staff");
    if (inbox && "send" in inbox) await inbox.send({ embeds: [embed(`Ticket #${ticket.id} cerrado`, `Motivo: ${ticket.closeReason}`)], files: [await transcriptFile(ticket, ctx.member.id)] });
    const user = await ctx.guild.members.fetch(ticket.userId).catch(() => null);
    await user
      ?.send({ embeds: [embed("Ticket cerrado", `Tu ticket #${ticket.id} se cerró.\n**Motivo:** ${ticket.closeReason}`)], files: [await transcriptFile(ticket, ctx.member.id)] })
      .catch((error) => logger.debug({ err: error }, "DM cerrado"));
    await ctx.i.editReply(ok("Ticket cerrado y transcripción guardada."));
  });

  route("tkt:reopen", "staff", "reply", async (ctx) => {
    const ticket = await reopenTicket(ctx.guild.id, Number(ctx.args[0]), ctx.member.id);
    const channel = await ticketChannel(ctx.guild, ticket);
    await channel.permissionOverwrites.edit(ticket.userId, PARTICIPANT, { type: OverwriteType.Member });
    await channel.send({ embeds: [embed("Ticket reabierto", `Reabierto por ${ctx.member}.`)], components: ticketControls(ticket.id) });
    await ctx.i.editReply(ok("Ticket reabierto."));
  });

  route("tkt:transcript", "staff", "reply", async (ctx) => {
    const ticket = await staffTicket(ctx);
    await ctx.i.editReply({ content: "Transcripción guardada.", files: [await transcriptFile(ticket, ctx.member.id)] });
  });
}
