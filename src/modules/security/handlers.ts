import { AuditLogEvent, AutoModerationActionType, AutoModerationRuleEventType, AutoModerationRuleTriggerType, ChannelType, type Guild, type GuildAuditLogsEntry, type GuildMember, type Message } from "discord.js";
import { findChannel, findRole, hasLevel, isOwner } from "../../bot/context.js";
import { route } from "../../bot/router.js";
import { db } from "../../database/client.js";
import { audit } from "../../services/audit.js";
import { getSettings, isInstalled, updateSettings } from "../../services/settings.js";
import { UserError } from "../../utils/errors.js";
import { logger } from "../../utils/logger.js";
import { button, embed, modal, ok, row, rows } from "../../utils/ui.js";
import { awardPoints } from "../rewards/service.js";
import { removePromotion } from "../promotions/service.js";
import { Detector } from "./detector.js";
import { escalate, getLevel, LEVELS, recordEvent, setLevel, type SecurityLevel } from "./service.js";

export const detector = new Detector();

export async function alert(guild: Guild, title: string, body: string, components: ReturnType<typeof rows> = []): Promise<void> {
  const channel = await findChannel(guild, "alertas-seguridad");
  if (channel && "send" in channel) await channel.send({ embeds: [embed(`🛡️ ${title}`, body, 0xf1c40f)], components, allowedMentions: { parse: [] } }).catch(() => {});
}

const emergencyButtons = () => rows(button("sec:level:EMERGENCY", "Activar emergencia", "Danger"), button("sec:level:NORMAL", "Volver a normal", "Success"));

async function exempt(member: GuildMember, ids: string[]): Promise<boolean> {
  return ids.includes(member.id) || member.roles.cache.some((r) => ids.includes(r.id)) || (await hasLevel(member, "staff"));
}

/** Devuelve true si el mensaje fue retirado y no debe procesarse más. */
export async function screenMessage(message: Message<true>): Promise<boolean> {
  const settings = await getSettings(message.guildId);
  const member = message.member;
  if (!(await isInstalled(message.guildId)) || !settings.modules.security || !member || (await exempt(member, settings.security.exemptIds))) return false;
  const finding = detector.inspect(
    { guildId: message.guildId, userId: member.id, content: message.content, mentions: message.mentions.users.size + message.mentions.roles.size + (message.content.includes("@everyone") ? 1 : 0) },
    settings.security,
  );
  const level = await getLevel(message.guildId);
  const newcomer = member.joinedTimestamp !== null && Date.now() - member.joinedTimestamp < settings.security.newMemberHours * 3600_000;
  // En Alerta o Emergencia se retienen los enlaces de cuentas recién llegadas
  if (!finding && (level === "ALERT" || level === "EMERGENCY") && newcomer && /https?:\/\//i.test(message.content)) {
    await message.delete().catch(() => {});
    await recordEvent({ guildId: message.guildId, type: "held-link", severity: "low", userId: member.id, detail: message.content.slice(0, 300) });
    await alert(message.guild, "Enlace retenido", `<@${member.id}> (recién llegado) en <#${message.channelId}>:\n${message.content.slice(0, 500)}`);
    return true;
  }
  if (!finding) return false;

  const first = detector.burst(`finding:${message.guildId}:${member.id}:${finding.type}`, 1, 60_000);
  const deleted = settings.security.deleteSpam ? await message.delete().then(() => true, () => false) : false;
  await recordEvent({ guildId: message.guildId, type: finding.type, severity: finding.severity, userId: member.id, detail: `${finding.detail}: ${message.content.slice(0, 300)}` });
  if (first) {
    await alert(message.guild, finding.detail, `<@${member.id}> en <#${message.channelId}>. ${deleted ? "Mensaje retirado." : "No retiré el mensaje."}`, rows(button(`sec:timeout:${member.id}`, "Aislar 10 min", "Danger")));
  }
  if (detector.burst(`spamwave:${message.guildId}`, 5, 60_000)) {
    if (await escalate(message.guildId, "ALERT", "Oleada de spam")) await alert(message.guild, "Nivel Alerta", "Muchos incidentes en un minuto.", emergencyButtons());
  } else await escalate(message.guildId, "CAUTION", finding.detail);
  return deleted;
}

export async function onJoin(member: GuildMember): Promise<void> {
  const settings = await getSettings(member.guild.id);
  if (!(await isInstalled(member.guild.id)) || !settings.modules.security) return;
  const { joinBurst, joinWindowSeconds } = settings.security;
  if (!detector.burst(`join:${member.guild.id}`, joinBurst, joinWindowSeconds * 1000)) return;
  await recordEvent({ guildId: member.guild.id, type: "raid", severity: "high", detail: `${joinBurst} entradas en ${joinWindowSeconds} s` });
  await escalate(member.guild.id, "ALERT", "Entradas masivas");
  await alert(member.guild, "Posible raid", `${joinBurst} personas entraron en ${joinWindowSeconds} s. No he expulsado a nadie; decide tú.`, emergencyButtons());
}

const WATCHED: Partial<Record<AuditLogEvent, string>> = {
  [AuditLogEvent.ChannelCreate]: "Creación de canales",
  [AuditLogEvent.ChannelDelete]: "Borrado de canales",
  [AuditLogEvent.RoleCreate]: "Creación de roles",
  [AuditLogEvent.RoleDelete]: "Borrado de roles",
  [AuditLogEvent.RoleUpdate]: "Cambios en roles",
  [AuditLogEvent.MemberRoleUpdate]: "Cambios de roles a miembros",
  [AuditLogEvent.ChannelOverwriteUpdate]: "Cambios de permisos",
  [AuditLogEvent.MemberBanAdd]: "Expulsiones permanentes",
  [AuditLogEvent.MemberKick]: "Expulsiones",
  [AuditLogEvent.WebhookCreate]: "Creación de webhooks",
};

export async function onAuditEntry(entry: GuildAuditLogsEntry, guild: Guild): Promise<void> {
  const settings = await getSettings(guild.id);
  const label = WATCHED[entry.action];
  if (!(await isInstalled(guild.id)) || !settings.modules.security || !label || !entry.executorId || entry.executorId === guild.client.user.id) return;
  if (settings.security.exemptIds.includes(entry.executorId) || entry.executorId === guild.ownerId) return;
  if (!detector.burst(`admin:${guild.id}:${entry.executorId}:${entry.action}`, settings.security.channelBurst, 60_000)) return;
  await recordEvent({ guildId: guild.id, type: "admin-action", severity: "high", userId: entry.executorId, detail: `${label} repetida` });
  await escalate(guild.id, "ALERT", label);
  await alert(guild, "Actividad administrativa inusual", `<@${entry.executorId}>: ${label.toLowerCase()} (${settings.security.channelBurst} en un minuto). Revisa el registro de auditoría.`, emergencyButtons());
}

/** Emergencia: se bloquea escribir en el canal de envíos. Al salir se restaura. */
export async function applyLevel(guild: Guild, level: SecurityLevel, actorId: string, reason: string): Promise<string> {
  await setLevel(guild.id, level, actorId, reason);
  const channel = await findChannel(guild, "subir-tiktok");
  let note = "";
  if (channel && channel.type === ChannelType.GuildText) {
    const settings = await getSettings(guild.id);
    const audience = settings.modules.verification ? await findRole(guild, "verified") : guild.roles.everyone;
    if (audience) {
      try {
        await channel.permissionOverwrites.edit(audience, { SendMessages: level === "EMERGENCY" ? false : true });
        note = level === "EMERGENCY" ? " Publicaciones bloqueadas." : " Publicaciones habilitadas.";
      } catch (error) {
        logger.warn({ err: error }, "No pude cambiar permisos del canal de envíos");
        note = " No pude cambiar los permisos de #subir-tiktok (falta Gestionar roles en el canal), pero el bot sí aplica el bloqueo a las publicaciones.";
      }
    }
  }
  await alert(guild, `Nivel ${LEVELS[level]}`, `Activado por <@${actorId}>.${note}`);
  return `Nivel de seguridad: **${LEVELS[level]}**.${note}`;
}

export async function createAutomodRules(guild: Guild): Promise<string> {
  if (!guild.members.me!.permissions.has("ManageGuild")) {
    return "AutoMod requiere que el bot tenga **Gestionar servidor**, que no pide por defecto. Concédelo temporalmente y vuelve a pulsar, o crea las reglas en Ajustes del servidor → AutoMod.";
  }
  const existing = await guild.autoModerationRules.fetch();
  const alerts = await findChannel(guild, "alertas-seguridad");
  const actions = [{ type: AutoModerationActionType.BlockMessage }, ...(alerts ? [{ type: AutoModerationActionType.SendAlertMessage, metadata: { channel: alerts.id } }] : [])];
  const wanted = [
    { name: "TikTok Growth · menciones", triggerType: AutoModerationRuleTriggerType.MentionSpam, triggerMetadata: { mentionTotalLimit: (await getSettings(guild.id)).security.mentionLimit } },
    { name: "TikTok Growth · spam", triggerType: AutoModerationRuleTriggerType.Spam },
  ];
  const results: string[] = [];
  for (const rule of wanted) {
    if (existing.some((r) => r.name === rule.name || r.triggerType === rule.triggerType)) {
      results.push(`${rule.name}: ya había una regla de ese tipo.`);
      continue;
    }
    try {
      await guild.autoModerationRules.create({ ...rule, eventType: AutoModerationRuleEventType.MessageSend, actions, enabled: true });
      results.push(`${rule.name}: creada.`);
    } catch (error) {
      results.push(`${rule.name}: Discord la rechazó (${error instanceof Error ? error.message : error}).`);
    }
  }
  return results.join("\n");
}

export function registerSecurityRoutes(): void {
  route("sec:level", "admin", "reply", async ({ i, guild, member, args }) => {
    const level = args[0] as SecurityLevel;
    if (!(level in LEVELS)) throw new UserError("Nivel no válido.");
    await i.editReply(ok(await applyLevel(guild, level, member.id, "Manual")));
  });
  route("sec:valid", "staff", "reply", async ({ i, guild, member, args }) => {
    const id = Number(args[0]);
    const claimed = await db.securityEvent.updateMany({ where: { id, guildId: guild.id, status: "OPEN" }, data: { status: "VALID" } });
    if (!claimed.count) throw new UserError("Ese reporte ya fue resuelto.");
    const event = await db.securityEvent.findUniqueOrThrow({ where: { id } });
    const promotionId = Number(event.refId?.split(":")[0]);
    const promotion = await removePromotion(guild.id, promotionId, member.id);
    if (promotion.channelId && promotion.messageId) {
      const channel = await guild.channels.fetch(promotion.channelId).catch(() => null);
      if (channel?.isTextBased()) await channel.messages.delete(promotion.messageId).catch(() => {});
    }
    if (event.userId && (await getSettings(guild.id)).modules.rewards) await awardPoints({ guildId: guild.id, userId: event.userId, kind: "spamReport", sourceKey: `report:${promotionId}:${event.userId}` });
    await i.editReply(ok("Publicación retirada y puntos asignados a quien reportó."));
  });
  route("sec:dismiss", "staff", "reply", async ({ i, guild, member, args }) => {
    const result = await db.securityEvent.updateMany({ where: { id: Number(args[0]), guildId: guild.id, status: "OPEN" }, data: { status: "DISMISSED" } });
    if (!result.count) throw new UserError("Ese reporte ya fue resuelto.");
    await audit({ guildId: guild.id, actorId: member.id, action: "Reporte descartado", resource: `security:${args[0]}`, channel: "logs-staff" });
    await i.editReply(ok("Reporte descartado."));
  });
  // El aislamiento siempre lo confirma una persona
  route("sec:timeout", "staff", "reply", async ({ i, args }) => {
    await i.editReply({ embeds: [embed("Confirmar aislamiento", `¿Aislar 10 minutos a <@${args[0]}>?`)], components: [row(button(`sec:dotimeout:${args[0]}`, "Sí, aislar", "Danger"))] });
  });
  route("sec:dotimeout", "staff", "update", async ({ i, guild, member, args }) => {
    const target = await guild.members.fetch(args[0]!).catch(() => null);
    if (!target) throw new UserError("Ya no está en el servidor.");
    if (isOwner(target) || !target.moderatable) throw new UserError("No puedo aislar a esa persona: falta «Aislar miembros» o su rol está por encima.");
    await target.timeout(10 * 60_000, `Confirmado por ${member.user.tag}`);
    await audit({ guildId: guild.id, actorId: member.id, action: "Miembro aislado 10 min", resource: `user:${target.id}`, channel: "logs-staff" });
    await i.editReply(ok("Aislado 10 minutos."));
  });
  route("sec:automod", "admin", "reply", async ({ i, guild, member }) => {
    const result = await createAutomodRules(guild);
    await audit({ guildId: guild.id, actorId: member.id, action: "AutoMod", context: { result } });
    await i.editReply({ embeds: [embed("Discord AutoMod", result)] });
  });
  route("sec:exempt", "admin", "modal", async ({ i, guild }) => {
    if (i.isModalSubmit()) return;
    const { security } = await getSettings(guild.id);
    await i.showModal(modal("sec:saveexempt", "Lista de excepciones", [{ id: "ids", label: "IDs de usuarios o roles (coma)", value: security.exemptIds.join(", "), required: false, long: true }]));
  });
  route("sec:saveexempt", "admin", "reply", async ({ i, guild, member, field }) => {
    const ids = field("ids").split(/[\s,]+/).filter((id) => /^\d{15,22}$/.test(id));
    await updateSettings(guild.id, (s) => { s.security.exemptIds = ids; });
    await audit({ guildId: guild.id, actorId: member.id, action: "Cambio de configuración", resource: "security.exemptIds", channel: "logs-staff" });
    await i.editReply(ok(`${ids.length} excepciones guardadas.`));
  });
  route("sec:events", "staff", "update", async ({ i, guild }) => {
    const list = await db.securityEvent.findMany({ where: { guildId: guild.id }, orderBy: { id: "desc" }, take: 10 });
    await i.editReply({
      embeds: [embed("Eventos de seguridad", list.map((e) => `**#${e.id}** ${e.type} · ${e.severity} ${e.userId ? `· <@${e.userId}>` : ""}\n${e.detail.slice(0, 120)}`).join("\n") || "Sin eventos.")],
      components: [row(button("ctl:page:sec", "Volver", "Primary"))],
    });
  });
}
