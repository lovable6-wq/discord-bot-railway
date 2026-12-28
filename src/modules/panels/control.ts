import { ChannelSelectMenuBuilder, ChannelType, RoleSelectMenuBuilder, type Guild } from "discord.js";
import { findRole, isOwner } from "../../bot/context.js";
import { route, type Ctx } from "../../bot/router.js";
import { ALL_CHANNELS, CATEGORIES, ROLES } from "../../config/blueprint.js";
import { db } from "../../database/client.js";
import { audit } from "../../services/audit.js";
import { getSettings, MODULE_NAMES, updateSettings, type ModuleName, type Settings } from "../../services/settings.js";
import { UserError } from "../../utils/errors.js";
import { discordTime, isValidZone } from "../../utils/time.js";
import { button, embed, modal, ok, row, rows, select } from "../../utils/ui.js";
import { announcementMenu } from "../announcements/handlers.js";
import { getBenefit, getBenefits, setBenefit, type BenefitKey } from "../boosters/service.js";
import { reconcileBoosters } from "../boosters/handlers.js";
import { integrationsView } from "../integrations/handlers.js";
import { diagnose, selfHeal } from "../maintenance/diagnostics.js";
import { stats } from "../maintenance/status.js";
import { PROMOTION_TYPES, type PromotionType } from "../promotions/service.js";
import { getLevel, LEVELS } from "../security/service.js";
import { discordGateway } from "../setup/discordGateway.js";
import { buildOverwrites } from "../setup/installer.js";
import { getTutorial, saveTutorial, TUTORIALS, type TutorialKey } from "../tutorials/content.js";
import { publishAllPanels } from "./publisher.js";

const back = () => button("ctl:open", "◀ Volver", "Primary");

const MENU: [string, string][] = [
  ["cfg", "Configuración"], ["ch", "Canales"], ["roles", "Roles"], ["promo", "Promociones"], ["boost", "Boosters"],
  ["ann", "Anuncios"], ["rew", "Recompensas"], ["tkt", "Tickets"], ["sec", "Anti-Raid"], ["int", "Integraciones"],
  ["logs", "Logs"], ["diag", "Diagnóstico"],
];

export async function controlHome(guild: Guild) {
  const s = await stats(guild);
  return {
    embeds: [embed("🎛️ GROWTH CONTROL CENTER").addFields(
      { name: "Bot", value: "🟢 En línea", inline: true },
      { name: "PostgreSQL", value: s.database ? "🟢 Conectado" : "🔴 Sin conexión", inline: true },
      { name: "Miembros", value: String(guild.memberCount), inline: true },
      { name: "Publicaciones", value: String(s.publications), inline: true },
      { name: "Pendientes", value: String(s.pending), inline: true },
      { name: "Tickets abiertos", value: String(s.tickets), inline: true },
      { name: "Boosters", value: String(s.boosters), inline: true },
      { name: "Alertas (24 h)", value: `${s.alerts} · ${LEVELS[s.level]}`, inline: true },
      { name: "Última sincronización", value: s.lastSync ? discordTime(s.lastSync, "R") : "Nunca", inline: true },
    )],
    components: rows(...MENU.map(([key, label]) => button(`ctl:page:${key}`, label)), button("ctl:open", "🔄 Actualizar", "Primary")),
  };
}

/** Cambia ajustes y deja constancia; los valores inválidos se explican. */
async function change(ctx: Ctx, what: string, mutate: (s: Settings) => void) {
  try {
    await updateSettings(ctx.guild.id, mutate);
  } catch (error) {
    if ((error as Error).name === "ZodError") throw new UserError("Valor fuera de rango. Revisa los números introducidos.");
    throw error;
  }
  await audit({ guildId: ctx.guild.id, actorId: ctx.member.id, action: "Cambio de configuración", resource: what, channel: "logs-staff" });
}

const num = (ctx: Ctx, id: string) => {
  const value = Number(ctx.field(id));
  if (ctx.field(id) === "" || !Number.isInteger(value)) throw new UserError("Introduce números enteros.");
  return value;
};

const yesNo = (value: string) => /^(s|si|sí|1|on|true)$/i.test(value);

async function page(ctx: Ctx, key: string, offset = 0): Promise<object> {
  const guild = ctx.guild;
  const settings = await getSettings(guild.id);
  switch (key) {
    case "cfg": {
      const p = settings.promotions;
      return {
        embeds: [embed("⚙️ Configuración", `**Cooldown:** ${p.cooldownSeconds} s\n**Límite:** ${p.limit} cada ${p.windowHours} h\n**Destacados duran:** ${p.featuredDays} días\n**Zona horaria:** ${settings.timezone}\n**@everyone:** ${settings.mentions.everyonePerWeek}/semana, ${settings.mentions.minHoursBetween} h de separación\n**Mensajes privados:** publicación ${settings.notifications.dmOnPublish ? "sí" : "no"}, Booster ${settings.notifications.dmOnBoost ? "sí" : "no"}, ticket ${settings.notifications.dmOnTicket ? "sí" : "no"}`)],
        components: [
          row(select("ctl:modules", "Módulos activos", (Object.keys(MODULE_NAMES) as ModuleName[]).map((m) => ({ value: m, label: MODULE_NAMES[m], default: settings.modules[m] })), true)),
          ...rows(
            button("ctl:limits", "Cooldown y límites"), button("ctl:mentions", "Menciones"), button("ctl:notify", "Notificaciones"),
            button("ctl:tz", "Zona horaria"), button("ctl:page:boost", "Beneficios"),
            button("ctl:rewardcfg", "Recompensas"), button("ctl:page:ch", "Canales"), button("ctl:page:roles", "Roles"),
            button("ctl:page:tut", "Tutoriales"), back(),
          ),
          row(select("ctl:approvers", "Quién aprueba @everyone", [
            { value: "none", label: "Solo administradores", default: !settings.mentions.approverRoleIds.length },
            ...(await db.roleConfig.findMany({ where: { guildId: guild.id, key: { in: ["moderator", "staff"] } } })).map((r) => ({ value: r.roleId, label: `Administradores + ${r.key === "moderator" ? "Moderador" : "Staff"}`, default: settings.mentions.approverRoleIds.includes(r.roleId) })),
          ])),
        ],
      };
    }
    case "ch": {
      const saved = await db.channelConfig.findMany({ where: { guildId: guild.id } });
      const lines = CATEGORIES.map((c) => `**${c.name}**: ${c.channels.map((ch) => { const s = saved.find((x) => x.channelId && x.key === ch.key); return s ? `<#${s.channelId}>` : `❌${ch.key}`; }).join(" ")}`);
      return {
        embeds: [embed("📺 Canales", lines.join("\n"))],
        components: [
          row(select("ctl:pickch", "Cambiar el canal asignado a… (1/2)", ALL_CHANNELS.slice(0, 25).map((c) => ({ value: c.key, label: `#${c.key}` })))),
          ...(ALL_CHANNELS.length > 25 ? [row(select("ctl:pickch:2", "Cambiar el canal asignado a… (2/2)", ALL_CHANNELS.slice(25).map((c) => ({ value: c.key, label: `#${c.key}` }))))] : []),
          row(button("ctl:repair", "Crear los que falten", "Success"), button("ctl:panels", "Actualizar paneles"), back()),
        ],
      };
    }
    case "roles": {
      const saved = await db.roleConfig.findMany({ where: { guildId: guild.id } });
      return {
        embeds: [embed("🎭 Roles", ROLES.map((r) => { const s = saved.find((x) => x.key === r.key); return `• ${r.name}: ${s ? `<@&${s.roleId}>` : "❌ sin configurar"}`; }).join("\n"))],
        components: [
          row(select("ctl:pickrole", "Cambiar el rol asignado a…", ROLES.map((r) => ({ value: r.key, label: r.name })))),
          row(button("ctl:grant", "Asignar rol de equipo"), button("ctl:repair", "Crear los que falten", "Success"), back()),
        ],
        allowedMentions: { parse: [] },
      };
    }
    case "promo": {
      const PAGE = 5;
      const where = { guildId: guild.id, status: { in: ["PENDING_APPROVAL", "AWAITING_CONSENT"] } };
      const total = await db.promotion.count({ where });
      const list = await db.promotion.findMany({ where, orderBy: { id: "asc" }, skip: offset * PAGE, take: PAGE });
      const ready = list.filter((p) => p.status === "PENDING_APPROVAL");
      return {
        embeds: [embed("🚀 Promociones", `**${total}** solicitudes abiertas\n\n${list.map((p) => `**#${p.id}** ${PROMOTION_TYPES[p.type as PromotionType]} · <@${p.userId}> · ${p.status === "AWAITING_CONSENT" ? "esperando permiso" : "lista"}\n${p.url}`).join("\n") || "Nada pendiente."}`)],
        components: [
          ...(ready.length ? [row(select("ctl:review", "Revisar solicitud", ready.map((p) => ({ value: String(p.id), label: `#${p.id} ${PROMOTION_TYPES[p.type as PromotionType]}` }))))] : []),
          row(button(`ctl:promopage:${offset - 1}`, "◀", "Secondary", offset <= 0), button(`ctl:promopage:${offset + 1}`, "▶", "Secondary", (offset + 1) * PAGE >= total)),
          row(button("promo:propose:ADMIN", "Proponer destacado", "Success"), button("ctl:limits", "Límites"), button("ctl:removepromo", "Retirar publicación", "Danger"), back()),
        ],
      };
    }
    case "boost": {
      const benefits = await getBenefits(guild.id);
      const active = await db.booster.findMany({ where: { guildId: guild.id, activeKey: { not: null } }, take: 20 });
      return {
        embeds: [embed("💎 Boosters", `**Activos (${active.length}):** ${active.map((b) => `<@${b.userId}>`).join(" ") || "ninguno"}\n\n${benefits.map((b) => `${b.enabled ? "🟢" : "⚪"} ${b.label}${b.unit === "color" ? `: #${b.value.toString(16).padStart(6, "0")}` : b.unit ? `: ${b.value} ${b.unit}` : ""}`).join("\n")}`)],
        components: [
          row(select("ctl:benefit", "Activar o desactivar un beneficio", benefits.map((b) => ({ value: b.key, label: `${b.enabled ? "Desactivar" : "Activar"}: ${b.label}` })))),
          row(button("ctl:boostcfg", "Cupos, periodo y color"), button("ctl:boostsync", "Revisar Boosters"), back()),
        ],
      };
    }
    case "rew": {
      const pending = await db.pointsHistory.count({ where: { guildId: guild.id, status: "PENDING" } });
      return {
        embeds: [embed("🏆 Recompensas", `**${pending}** contribuciones por validar.\nCierre: lunes 00:00 (${settings.timezone}). Plazo de reclamo: ${settings.rewards.claimHours} h. Reasignación: ${settings.rewards.reassign ? "sí" : "no"}.`)],
        components: rows(button("rew:validate:0", "Validar", "Success"), button("rew:ranking", "Clasificación"), button("rew:prizes", "Premios"), button("ctl:rewardcfg", "Puntos y plazos"), button("rew:reverse", "Revertir puntos"), button("rew:close", "Cerrar semana", "Danger"), back()),
      };
    }
    case "tkt": {
      const open = await db.ticket.findMany({ where: { guildId: guild.id, status: "OPEN" }, orderBy: [{ priority: "desc" }, { id: "asc" }], take: 15 });
      const closed = await db.ticket.count({ where: { guildId: guild.id, status: "CLOSED" } });
      return {
        embeds: [embed("🎫 Tickets", `${open.map((t) => `${t.priority ? "💎 " : ""}#${t.id} <#${t.channelId}> · <@${t.userId}> · ${t.claimedById ? `atiende <@${t.claimedById}>` : "sin reclamar"}`).join("\n") || "No hay tickets abiertos."}\n\nCerrados en el historial: ${closed}\nUno abierto por categoría: ${settings.tickets.onePerCategory ? "sí" : "no"}`)],
        components: [row(button("ctl:onepercat", settings.tickets.onePerCategory ? "Permitir varios por categoría" : "Limitar a uno por categoría"), back())],
      };
    }
    case "sec": {
      const s = settings.security;
      return {
        embeds: [embed("🛡️ Anti-Raid", `**Nivel:** ${LEVELS[await getLevel(guild.id)]}\n**Raid:** ${s.joinBurst} entradas en ${s.joinWindowSeconds} s\n**Spam:** ${s.messageBurst} mensajes en 8 s o ${s.repeatLimit} repetidos\n**Menciones:** ${s.mentionLimit}\n**Retirar spam:** ${s.deleteSpam ? "sí" : "no"} · **Bloquear invitaciones:** ${s.blockInvites ? "sí" : "no"}\n**Excepciones:** ${s.exemptIds.length}`)],
        components: rows(
          button("sec:level:EMERGENCY", "Modo emergencia", "Danger"), button("sec:level:NORMAL", "Modo normal", "Success"), button("sec:level:CAUTION", "Precaución"), button("sec:level:ALERT", "Alerta"),
          button("ctl:togglepromo", settings.modules.promotions ? "Desactivar promociones" : "Activar promociones", settings.modules.promotions ? "Danger" : "Success"),
          button("ctl:seccfg", "Umbrales"), button("sec:exempt", "Excepciones"), button("sec:automod", "Reglas AutoMod"), button("sec:events", "Eventos"), back(),
        ),
      };
    }
    case "int":
      return integrationsView();
    case "ann":
      return announcementMenu();
    case "logs": {
      const PAGE = 10;
      const total = await db.auditLog.count({ where: { guildId: guild.id } });
      const list = await db.auditLog.findMany({ where: { guildId: guild.id }, orderBy: { id: "desc" }, skip: offset * PAGE, take: PAGE });
      return {
        embeds: [embed(`📒 Logs · página ${offset + 1}/${Math.max(1, Math.ceil(total / PAGE))}`, list.map((l) => `**#${l.id}** ${discordTime(l.createdAt, "R")} ${l.action} · ${l.result}${l.actorId ? ` · <@${l.actorId}>` : ""}${l.resource ? ` · ${l.resource}` : ""}`).join("\n") || "Sin registros.")],
        components: [row(button(`ctl:logs:${offset - 1}`, "◀ Más recientes", "Secondary", offset <= 0), button(`ctl:logs:${offset + 1}`, "Anteriores ▶", "Secondary", (offset + 1) * PAGE >= total), back())],
      };
    }
    case "diag": {
      const d = await diagnose(guild);
      return {
        embeds: [embed("🩺 Diagnóstico", `${d.problems.length ? d.problems.map((p) => `❌ ${p}`).join("\n") : "✅ Sin problemas."}\n\n${d.notes.map((n) => `ℹ️ ${n}`).join("\n")}`)],
        components: [row(button("ctl:heal", "Reparar", "Success"), button("ctl:page:diag", "Volver a comprobar"), button("setup:plan", "Asistente de instalación"), back())],
      };
    }
    case "tut":
      return {
        embeds: [embed("📚 Tutoriales", "Elige uno para editarlo. Usa `<#nombre-de-canal>` para enlazar canales. Al guardar se actualizan los paneles publicados.")],
        components: [row(select("ctl:tutorial", "Tutorial a editar", Object.entries(TUTORIALS).map(([value, t]) => ({ value, label: t.title.slice(0, 100) })))), row(button("ctl:panels", "Actualizar todos", "Success"), back())],
      };
    default:
      throw new UserError("Sección desconocida.");
  }
}

export function registerControlRoutes(): void {
  route("ctl:open", "admin", "update", async ({ i, guild }) => i.editReply(await controlHome(guild)));
  route("ctl:page", "admin", "update", async (ctx) => ctx.i.editReply(await page(ctx, ctx.args[0]!)));
  route("ctl:logs", "admin", "update", async (ctx) => ctx.i.editReply(await page(ctx, "logs", Math.max(0, Number(ctx.args[0])))));
  route("ctl:promopage", "admin", "update", async (ctx) => ctx.i.editReply(await page(ctx, "promo", Math.max(0, Number(ctx.args[0])))));

  route("ctl:modules", "admin", "update", async (ctx) => {
    await change(ctx, "modules", (s) => { for (const m of Object.keys(MODULE_NAMES) as ModuleName[]) s.modules[m] = ctx.values.includes(m); });
    await ctx.i.editReply(await page(ctx, "cfg"));
    if (ctx.guild.channels.cache.size) await ctx.i.followUp({ content: "Si cambiaste la verificación, aplica los permisos a los canales:", components: [row(button("ctl:perms", "Aplicar permisos"))], flags: 64 });
  });
  route("ctl:perms", "admin", "reply", async ({ i, guild, member }) => {
    // Solo canales creados por el bot: los ajenos conservan sus permisos
    const gateway = discordGateway(guild);
    const settings = await getSettings(guild.id);
    const roleIds = Object.fromEntries((await db.roleConfig.findMany({ where: { guildId: guild.id } })).map((r) => [r.key, r.roleId]));
    const channels = await db.channelConfig.findMany({ where: { guildId: guild.id, createdByBot: true } });
    const grantable = new Set([...gateway.botPermissions(), "CreatePublicThreads", "CreatePrivateThreads", "SendMessagesInThreads"] as const);
    let count = 0;
    for (const spec of ALL_CHANNELS) {
      const found = channels.find((c) => c.key === spec.key);
      if (!found) continue;
      await gateway.setOverwrites(found.channelId, buildOverwrites(spec.access, { everyone: guild.id, bot: guild.client.user.id, roles: roleIds }, { verification: settings.modules.verification, grantable }));
      count++;
    }
    await audit({ guildId: guild.id, actorId: member.id, action: "Permisos de canales aplicados", context: { canales: count }, channel: "logs-staff" });
    await i.editReply(ok(`Permisos aplicados a ${count} canales.`));
  });

  route("ctl:limits", "admin", "modal", async ({ i, guild }) => {
    if (i.isModalSubmit()) return;
    const p = (await getSettings(guild.id)).promotions;
    await i.showModal(modal("ctl:savelimits", "Cooldown y límites", [
      { id: "cooldown", label: "Cooldown (segundos)", value: String(p.cooldownSeconds) },
      { id: "limit", label: "Publicaciones por ventana", value: String(p.limit) },
      { id: "window", label: "Ventana (horas)", value: String(p.windowHours) },
      { id: "days", label: "Duración de destacados (días)", value: String(p.featuredDays) },
    ]));
  });
  route("ctl:savelimits", "admin", "reply", async (ctx) => {
    const values = { cooldownSeconds: num(ctx, "cooldown"), limit: num(ctx, "limit"), windowHours: num(ctx, "window"), featuredDays: num(ctx, "days") };
    await change(ctx, "promotions", (s) => { s.promotions = values; });
    await ctx.i.editReply(ok("Límites guardados."));
  });
  route("ctl:mentions", "admin", "modal", async ({ i, guild }) => {
    if (i.isModalSubmit()) return;
    const m = (await getSettings(guild.id)).mentions;
    await i.showModal(modal("ctl:savementions", "Menciones globales", [
      { id: "max", label: "Máximo de @everyone por semana (0-7)", value: String(m.everyonePerWeek) },
      { id: "gap", label: "Horas mínimas entre menciones", value: String(m.minHoursBetween) },
      { id: "channels", label: "Canales permitidos (nombres, coma)", value: m.channels.join(", "), required: false },
    ]));
  });
  route("ctl:savementions", "admin", "reply", async (ctx) => {
    const channels = ctx.field("channels").split(",").map((c) => c.trim().replace("#", "")).filter(Boolean);
    const unknown = channels.filter((c) => !ALL_CHANNELS.some((x) => x.key === c));
    if (unknown.length) throw new UserError(`Canales desconocidos: ${unknown.join(", ")}`);
    const [max, gap] = [num(ctx, "max"), num(ctx, "gap")];
    await change(ctx, "mentions", (s) => { Object.assign(s.mentions, { everyonePerWeek: max, minHoursBetween: gap, channels }); });
    await ctx.i.editReply(ok("Menciones configuradas."));
  });
  route("ctl:approvers", "admin", "update", async (ctx) => {
    await change(ctx, "mentions.approvers", (s) => { s.mentions.approverRoleIds = ctx.values.filter((v) => v !== "none"); });
    await ctx.i.editReply(await page(ctx, "cfg"));
  });
  route("ctl:notify", "admin", "modal", async ({ i, guild }) => {
    if (i.isModalSubmit()) return;
    const n = (await getSettings(guild.id)).notifications;
    const v = (x: boolean) => (x ? "si" : "no");
    await i.showModal(modal("ctl:savenotify", "Mensajes privados", [
      { id: "publish", label: "Avisar al publicar (si/no)", value: v(n.dmOnPublish) },
      { id: "boost", label: "Avisar al impulsar (si/no)", value: v(n.dmOnBoost) },
      { id: "ticket", label: "Avisar al abrir ticket (si/no)", value: v(n.dmOnTicket) },
    ]));
  });
  route("ctl:savenotify", "admin", "reply", async (ctx) => {
    await change(ctx, "notifications", (s) => { s.notifications = { dmOnPublish: yesNo(ctx.field("publish")), dmOnBoost: yesNo(ctx.field("boost")), dmOnTicket: yesNo(ctx.field("ticket")) }; });
    await ctx.i.editReply(ok("Notificaciones guardadas."));
  });
  route("ctl:tz", "admin", "modal", async ({ i, guild }) => {
    if (i.isModalSubmit()) return;
    await i.showModal(modal("ctl:savetz", "Zona horaria", [{ id: "tz", label: "Zona IANA", value: (await getSettings(guild.id)).timezone }]));
  });
  route("ctl:savetz", "admin", "reply", async (ctx) => {
    const zone = ctx.field("tz");
    if (!isValidZone(zone)) throw new UserError("Zona no válida. Ejemplo: America/Mexico_City");
    await change(ctx, "timezone", (s) => { s.timezone = zone; });
    await db.scheduledJob.deleteMany({ where: { name: "weekly-close" } });
    await ctx.i.editReply(ok(`Zona horaria: ${zone}.`));
  });
  route("ctl:rewardcfg", "admin", "modal", async ({ i, guild }) => {
    if (i.isModalSubmit()) return;
    const r = (await getSettings(guild.id)).rewards;
    await i.showModal(modal("ctl:saverewards", "Recompensas", [
      { id: "points", label: "Feedback, spam, ayuda, revisión, evidencia", value: [r.feedback, r.spamReport, r.helpNewMember, r.review, r.evidence].join(", ") },
      { id: "consistency", label: "Puntos de consistencia, días necesarios", value: `${r.consistency}, ${r.consistencyDays}` },
      { id: "hours", label: "Horas para reclamar", value: String(r.claimHours) },
      { id: "reassign", label: "Reasignar premio expirado (si/no)", value: r.reassign ? "si" : "no" },
    ]));
  });
  route("ctl:saverewards", "admin", "reply", async (ctx) => {
    const list = (id: string, n: number) => {
      const values = ctx.field(id).split(",").map((v) => Number(v.trim()));
      if (values.length !== n || values.some((v) => !Number.isInteger(v))) throw new UserError(`Escribe ${n} números separados por comas.`);
      return values;
    };
    const [feedback, spamReport, helpNewMember, review, evidence] = list("points", 5) as [number, number, number, number, number];
    const [consistency, consistencyDays] = list("consistency", 2) as [number, number];
    const claimHours = num(ctx, "hours");
    await change(ctx, "rewards", (s) => { s.rewards = { feedback, spamReport, helpNewMember, review, evidence, consistency, consistencyDays, claimHours, reassign: yesNo(ctx.field("reassign")) }; });
    await ctx.i.editReply(ok("Recompensas guardadas."));
  });
  route("ctl:seccfg", "admin", "modal", async ({ i, guild }) => {
    if (i.isModalSubmit()) return;
    const s = (await getSettings(guild.id)).security;
    await i.showModal(modal("ctl:savesec", "Umbrales Anti-Raid", [
      { id: "raid", label: "Entradas, segundos", value: `${s.joinBurst}, ${s.joinWindowSeconds}` },
      { id: "spam", label: "Mensajes en 8 s, repetidos", value: `${s.messageBurst}, ${s.repeatLimit}` },
      { id: "other", label: "Menciones, acciones admin por minuto", value: `${s.mentionLimit}, ${s.channelBurst}` },
      { id: "delete", label: "Retirar spam (si/no)", value: s.deleteSpam ? "si" : "no" },
      { id: "invites", label: "Bloquear invitaciones (si/no)", value: s.blockInvites ? "si" : "no" },
    ]));
  });
  route("ctl:savesec", "admin", "reply", async (ctx) => {
    const pair = (id: string) => {
      const values = ctx.field(id).split(",").map((v) => Number(v.trim()));
      if (values.length !== 2 || values.some((v) => !Number.isInteger(v))) throw new UserError("Escribe dos números separados por coma.");
      return values as [number, number];
    };
    const [joinBurst, joinWindowSeconds] = pair("raid");
    const [messageBurst, repeatLimit] = pair("spam");
    const [mentionLimit, channelBurst] = pair("other");
    await change(ctx, "security", (s) => { Object.assign(s.security, { joinBurst, joinWindowSeconds, messageBurst, repeatLimit, mentionLimit, channelBurst, deleteSpam: yesNo(ctx.field("delete")), blockInvites: yesNo(ctx.field("invites")) }); });
    await ctx.i.editReply(ok("Umbrales guardados."));
  });
  route("ctl:togglepromo", "admin", "update", async (ctx) => {
    await change(ctx, "modules.promotions", (s) => { s.modules.promotions = !s.modules.promotions; });
    await ctx.i.editReply(await page(ctx, "sec"));
  });
  route("ctl:onepercat", "admin", "update", async (ctx) => {
    await change(ctx, "tickets.onePerCategory", (s) => { s.tickets.onePerCategory = !s.tickets.onePerCategory; });
    await ctx.i.editReply(await page(ctx, "tkt"));
  });

  route("ctl:pickch", "admin", "update", async ({ i, values }) => {
    const menu = new ChannelSelectMenuBuilder().setCustomId(`ctl:setch:${values[0]}`).setPlaceholder(`Nuevo canal para #${values[0]}`).setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
    await i.editReply({ embeds: [embed("Cambiar canal", `Elige qué canal hará de **#${values[0]}**.`)], components: [row(menu), row(button("ctl:page:ch", "Cancelar"))] });
  });
  route("ctl:setch", "admin", "update", async (ctx) => {
    const key = ctx.args[0]!;
    await db.channelConfig.upsert({ where: { guildId_key: { guildId: ctx.guild.id, key } }, create: { guildId: ctx.guild.id, key, channelId: ctx.values[0]! }, update: { channelId: ctx.values[0]!, createdByBot: false } });
    await audit({ guildId: ctx.guild.id, actorId: ctx.member.id, action: "Cambio de configuración", resource: `channel:${key}`, channel: "logs-staff" });
    await publishAllPanels(ctx.guild);
    await ctx.i.editReply(await page(ctx, "ch"));
  });
  route("ctl:pickrole", "admin", "update", async ({ i, values }) => {
    const menu = new RoleSelectMenuBuilder().setCustomId(`ctl:setrole:${values[0]}`).setPlaceholder("Nuevo rol");
    await i.editReply({ embeds: [embed("Cambiar rol", `Elige el rol para **${ROLES.find((r) => r.key === values[0])?.name}**.`)], components: [row(menu), row(button("ctl:page:roles", "Cancelar"))] });
  });
  route("ctl:setrole", "admin", "update", async (ctx) => {
    if (!isOwner(ctx.member)) throw new UserError("Solo el propietario, OWNER_IDS o quien tenga Administrador puede reasignar roles.");
    const key = ctx.args[0]!;
    const role = await ctx.guild.roles.fetch(ctx.values[0]!);
    if (!role || role.id === ctx.guild.id || role.managed) throw new UserError("Ese rol no se puede usar.");
    // Evita que un rol autoasignable tenga permisos de gestión
    if (["promoter", "notify-tiktok", "notify-general", "verified", "member"].includes(key) && role.permissions.any(["Administrator", "ManageGuild", "ManageRoles", "ManageChannels", "ManageMessages", "BanMembers", "KickMembers", "ModerateMembers", "MentionEveryone"], false)) {
      throw new UserError("Ese rol tiene permisos de gestión y cualquiera podría obtenerlo.");
    }
    await db.roleConfig.upsert({ where: { guildId_key: { guildId: ctx.guild.id, key } }, create: { guildId: ctx.guild.id, key, roleId: role.id }, update: { roleId: role.id, createdByBot: false } });
    await audit({ guildId: ctx.guild.id, actorId: ctx.member.id, action: "Cambio de configuración", resource: `role:${key}`, channel: "logs-staff" });
    await ctx.i.editReply(await page(ctx, "roles"));
  });
  route("ctl:grant", "admin", "modal", async ({ i }) => {
    if (i.isModalSubmit()) return;
    await i.showModal(modal("ctl:dogrant", "Asignar o quitar rol de equipo", [{ id: "user", label: "ID del usuario" }, { id: "role", label: "admin, moderator o staff" }]));
  });
  route("ctl:dogrant", "admin", "reply", async ({ i, guild, member, field }) => {
    const key = field("role").toLowerCase();
    if (!["admin", "moderator", "staff"].includes(key)) throw new UserError("Escribe admin, moderator o staff.");
    if (key === "admin" && !isOwner(member)) throw new UserError("Solo el propietario o un administrador del servidor puede dar Administrador.");
    const target = await guild.members.fetch(field("user")).catch(() => null);
    const role = await findRole(guild, key);
    if (!target || !role) throw new UserError("No encuentro al usuario o el rol.");
    const has = target.roles.cache.has(role.id);
    await (has ? target.roles.remove(role) : target.roles.add(role));
    await audit({ guildId: guild.id, actorId: member.id, action: has ? "Rol retirado" : "Rol asignado", resource: `${key}:${target.id}`, channel: "logs-staff" });
    await i.editReply(ok(`${has ? "Quité" : "Asigné"} ${role.name} a ${target.user.tag}.`));
  });
  route("ctl:repair", "admin", "reply", async ({ i }) => {
    await i.editReply({ content: "Abre el asistente: te muestra qué falta antes de crear nada.", components: [row(button("setup:plan", "Ver plan", "Primary"))] });
  });
  route("ctl:panels", "admin", "reply", async ({ i, guild, member }) => {
    const result = await publishAllPanels(guild);
    await audit({ guildId: guild.id, actorId: member.id, action: "Paneles actualizados", context: result, channel: "logs-staff" });
    await i.editReply(ok(`${result.created} nuevos, ${result.updated} actualizados.${result.errors.length ? `\n${result.errors.join("\n").slice(0, 1500)}` : ""}`));
  });
  route("ctl:heal", "admin", "update", async (ctx) => {
    await selfHeal(ctx.guild);
    await ctx.i.editReply(await page(ctx, "diag"));
  });

  route("ctl:review", "admin", "reply", async ({ i, guild, values }) => {
    const promotion = await db.promotion.findFirst({ where: { id: Number(values[0]), guildId: guild.id, status: "PENDING_APPROVAL" } });
    if (!promotion) throw new UserError("Esa solicitud ya no está pendiente.");
    await i.editReply({
      embeds: [embed(`Solicitud #${promotion.id}`, `<@${promotion.userId}> · ${PROMOTION_TYPES[promotion.type as PromotionType]}\n${promotion.url}`)],
      components: [row(button(`promo:approve:${promotion.id}`, "Aprobar y publicar", "Success"), button(`promo:reject:${promotion.id}`, "Rechazar", "Danger"))],
    });
  });
  route("ctl:removepromo", "admin", "modal", async ({ i }) => {
    if (i.isModalSubmit()) return;
    await i.showModal(modal("ctl:doremovepromo", "Retirar publicación", [{ id: "id", label: "Número de publicación" }]));
  });
  route("ctl:doremovepromo", "admin", "reply", async ({ i, field }) => {
    const id = Number(field("id").replace("#", "")) || 0;
    await i.editReply({ content: `¿Retirar la publicación #${id}?`, components: [row(button(`promo:remove:${id}`, "Sí, retirar", "Danger"))] });
  });

  route("ctl:benefit", "admin", "update", async (ctx) => {
    const key = ctx.values[0] as BenefitKey;
    const current = await getBenefit(ctx.guild.id, key);
    await setBenefit(ctx.guild.id, key, { enabled: !current.enabled });
    await audit({ guildId: ctx.guild.id, actorId: ctx.member.id, action: "Cambio de configuración", resource: `benefit:${key}`, channel: "logs-staff" });
    await publishAllPanels(ctx.guild);
    await ctx.i.editReply(await page(ctx, "boost"));
  });
  route("ctl:boostcfg", "admin", "modal", async ({ i, guild }) => {
    if (i.isModalSubmit()) return;
    await i.showModal(modal("ctl:saveboost", "Beneficios Booster", [
      { id: "slots", label: "Cupos adicionales", value: String((await getBenefit(guild.id, "extraSlots")).value) },
      { id: "days", label: "Días entre destacados", value: String((await getBenefit(guild.id, "featured")).value) },
      { id: "color", label: "Color del rol (hex)", value: (await getBenefit(guild.id, "color")).value.toString(16).padStart(6, "0") },
    ]));
  });
  route("ctl:saveboost", "admin", "reply", async (ctx) => {
    const slots = num(ctx, "slots");
    const days = num(ctx, "days");
    const hex = ctx.field("color").replace("#", "");
    if (slots < 0 || slots > 50 || days < 1 || days > 365 || !/^[0-9a-f]{6}$/i.test(hex)) throw new UserError("Cupos 0-50, días 1-365 y color de 6 dígitos hex.");
    await setBenefit(ctx.guild.id, "extraSlots", { value: slots });
    await setBenefit(ctx.guild.id, "featured", { value: days });
    await setBenefit(ctx.guild.id, "color", { value: parseInt(hex, 16) });
    const role = await findRole(ctx.guild, "booster");
    const color = await getBenefit(ctx.guild.id, "color");
    if (role && color.enabled) await role.edit({ colors: { primaryColor: color.value } });
    await audit({ guildId: ctx.guild.id, actorId: ctx.member.id, action: "Cambio de configuración", resource: "boosters", channel: "logs-staff" });
    await publishAllPanels(ctx.guild);
    await ctx.i.editReply(ok("Beneficios guardados."));
  });
  route("ctl:boostsync", "admin", "reply", async ({ i, guild }) => {
    await i.editReply(ok(`Revisados ${await reconcileBoosters(guild)} miembros con impulso o registro.`));
  });

  route("ctl:tutorial", "admin", "modal", async ({ i, guild, values }) => {
    if (i.isModalSubmit()) return;
    const key = values[0] as TutorialKey;
    const t = await getTutorial(guild.id, key);
    await i.showModal(modal(`ctl:savetutorial:${key}`, "Editar tutorial", [{ id: "title", label: "Título", value: t.title }, { id: "body", label: "Texto", value: t.body, long: true, max: 4000 }]));
  });
  route("ctl:savetutorial", "admin", "reply", async ({ i, guild, member, args, field }) => {
    const key = args[0] as TutorialKey;
    if (!(key in TUTORIALS)) throw new UserError("Tutorial desconocido.");
    await saveTutorial(guild.id, key, field("title"), field("body"));
    await audit({ guildId: guild.id, actorId: member.id, action: "Cambio de configuración", resource: `tutorial:${key}`, channel: "logs-staff" });
    await publishAllPanels(guild);
    await i.editReply(ok("Tutorial actualizado en los paneles."));
  });
}
