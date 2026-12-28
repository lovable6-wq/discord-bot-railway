import type { Ticket } from "@prisma/client";
import { db, isUniqueViolation } from "../../database/client.js";
import { audit } from "../../services/audit.js";
import { getSettings } from "../../services/settings.js";
import { UserError } from "../../utils/errors.js";

export const TICKET_CATEGORIES = {
  report: "Reportar usuario",
  promotion: "Problema con promoción",
  reward: "Problema con recompensas",
  booster: "Problema con Booster",
  general: "Consulta general",
} as const;
export type TicketCategory = keyof typeof TICKET_CATEGORIES;

export async function reserveTicket(guildId: string, userId: string, category: TicketCategory, priority: boolean): Promise<Ticket> {
  const settings = await getSettings(guildId);
  if (!settings.modules.tickets) throw new UserError("Los tickets están desactivados.");
  if (!(category in TICKET_CATEGORIES)) throw new UserError("Categoría no válida.");
  const openKey = settings.tickets.onePerCategory ? `${userId}:${category}` : `${userId}:${category}:${Date.now()}`;
  if ((await db.ticket.count({ where: { guildId, userId, status: "OPEN" } })) >= 5) throw new UserError("Tienes demasiados tickets abiertos.");
  try {
    return await db.ticket.create({ data: { guildId, userId, category, priority, openKey } });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const existing = await db.ticket.findUnique({ where: { guildId_openKey: { guildId, openKey } } });
    throw new UserError(`Ya tienes un ticket abierto de este tipo${existing?.channelId ? `: <#${existing.channelId}>` : ""}.`);
  }
}

export async function discardTicket(id: number): Promise<void> {
  await db.ticket.update({ where: { id }, data: { status: "FAILED", openKey: null } });
}

export async function getTicket(guildId: string, id: number): Promise<Ticket> {
  const ticket = await db.ticket.findFirst({ where: { id, guildId } });
  if (!ticket) throw new UserError("No encuentro ese ticket.");
  return ticket;
}

export async function claimTicket(guildId: string, id: number, staffId: string): Promise<void> {
  const result = await db.ticket.updateMany({ where: { id, guildId, status: "OPEN", claimedById: null }, data: { claimedById: staffId } });
  if (!result.count) {
    const ticket = await getTicket(guildId, id);
    throw new UserError(ticket.claimedById ? `Ya lo atiende <@${ticket.claimedById}>.` : "El ticket está cerrado.");
  }
  await audit({ guildId, actorId: staffId, action: "Ticket reclamado", resource: `ticket:${id}`, channel: "logs-staff" });
}

export async function closeTicket(guildId: string, id: number, actorId: string, reason: string): Promise<Ticket> {
  const result = await db.ticket.updateMany({
    where: { id, guildId, status: "OPEN" },
    data: { status: "CLOSED", openKey: null, closedById: actorId, closeReason: reason, closedAt: new Date() },
  });
  if (!result.count) throw new UserError("El ticket ya está cerrado.");
  await audit({ guildId, actorId, action: "Ticket cerrado", resource: `ticket:${id}`, context: { motivo: reason }, channel: "logs-staff" });
  return getTicket(guildId, id);
}

export async function reopenTicket(guildId: string, id: number, actorId: string): Promise<Ticket> {
  const ticket = await getTicket(guildId, id);
  if (ticket.status !== "CLOSED") throw new UserError("El ticket no está cerrado.");
  try {
    const result = await db.ticket.updateMany({
      where: { id, guildId, status: "CLOSED" },
      data: { status: "OPEN", openKey: `${ticket.userId}:${ticket.category}`, closedAt: null, closedById: null, closeReason: null },
    });
    if (!result.count) throw new UserError("El ticket no está cerrado.");
  } catch (error) {
    if (isUniqueViolation(error)) throw new UserError("Esa persona ya tiene otro ticket abierto de este tipo.");
    throw error;
  }
  await audit({ guildId, actorId, action: "Ticket reabierto", resource: `ticket:${id}`, channel: "logs-staff" });
  return getTicket(guildId, id);
}

export async function recordMessage(ticketId: number, message: { id: string; authorId: string; authorTag: string; content: string; createdAt: Date }): Promise<void> {
  await db.ticketMessage.upsert({
    where: { messageId: message.id },
    create: { messageId: message.id, ticketId, authorId: message.authorId, authorTag: message.authorTag, content: message.content, createdAt: message.createdAt },
    update: { content: message.content },
  });
}

export async function buildTranscript(ticket: Ticket, createdBy: string): Promise<string> {
  const messages = await db.ticketMessage.findMany({ where: { ticketId: ticket.id }, orderBy: { createdAt: "asc" } });
  const header = [
    `Ticket #${ticket.id} · ${TICKET_CATEGORIES[ticket.category as TicketCategory]}`,
    `Usuario: ${ticket.userId}`,
    `Atendido por: ${ticket.claimedById ?? "nadie"}`,
    `Abierto: ${ticket.openedAt.toISOString()}`,
    `Cerrado: ${ticket.closedAt?.toISOString() ?? "abierto"}${ticket.closeReason ? ` · Motivo: ${ticket.closeReason}` : ""}`,
    "",
  ];
  const content = [...header, ...messages.map((m) => `[${m.createdAt.toISOString()}] ${m.authorTag}: ${m.content}`)].join("\n");
  await db.ticketTranscript.create({ data: { ticketId: ticket.id, createdBy, content } });
  return content;
}
