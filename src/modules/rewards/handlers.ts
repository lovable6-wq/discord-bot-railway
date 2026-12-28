import type { Guild } from "discord.js";
import { findChannel } from "../../bot/context.js";
import { route, type Ctx } from "../../bot/router.js";
import { db } from "../../database/client.js";
import { getSettings } from "../../services/settings.js";
import { UserError } from "../../utils/errors.js";
import { discordTime, previousWeekKey, weekKey } from "../../utils/time.js";
import { button, embed, modal, ok, row, rows, select } from "../../utils/ui.js";
import { requestFeatured } from "../promotions/service.js";
import { sendApprovalRequest } from "../promotions/ui.js";
import { closeWeek, KINDS, pendingClaim, ranking, redeemClaim, reverseEntry, reviewContribution, submitContribution, SUBMITTABLE, type Kind } from "./service.js";

export async function notifyWinners(guild: Guild): Promise<void> {
  const claims = await db.rewardClaim.findMany({ where: { guildId: guild.id, status: "PENDING", notifiedAt: null }, include: { winner: true } });
  for (const claim of claims) {
    const tie = claim.winner.tiedIds.length ? `\nHubo empate entre ${claim.winner.tiedIds.map((id) => `<@${id}>`).join(", ")} y se resolvió por sorteo.` : "";
    const member = await guild.members.fetch(claim.userId).catch(() => null);
    const sent = await member
      ?.send({ embeds: [embed("🏆 Ganaste la semana", `Tienes hasta ${discordTime(claim.expiresAt)} para reclamar tu promoción especial en el panel de recompensas de **${guild.name}**.`)] })
      .catch(() => null);
    const channel = await findChannel(guild, "panel-de-recompensas");
    const staff = await findChannel(guild, "logs-staff");
    if (staff && "send" in staff) await staff.send({ embeds: [embed("Ganador semanal", `<@${claim.userId}> · ${claim.winner.points} puntos · semana ${claim.winner.weekKey}.${tie}${sent ? "" : "\nNo pude enviarle mensaje privado."}`)], allowedMentions: { parse: [] } });
    // Sin DM, se avisa en el panel con una mención solo a esa persona
    if (!sent && channel && "send" in channel) await channel.send({ content: `<@${claim.userId}> ganaste la semana. Pulsa **Reclamar premio** antes de ${discordTime(claim.expiresAt)}.`, allowedMentions: { users: [claim.userId] } });
    await db.rewardClaim.update({ where: { id: claim.id }, data: { notifiedAt: new Date() } });
  }
}

async function validationView(ctx: Ctx, page: number) {
  const where = { guildId: ctx.guild.id, status: "PENDING" };
  const total = await db.pointsHistory.count({ where });
  const index = Math.min(Math.max(page, 0), Math.max(total - 1, 0));
  const entry = await db.pointsHistory.findFirst({ where, orderBy: { id: "asc" }, skip: index });
  const nav = row(button(`rew:validate:${index - 1}`, "◀ Anterior", "Secondary", index <= 0), button(`rew:validate:${index + 1}`, "Siguiente ▶", "Secondary", index >= total - 1), button("ctl:page:rew", "Volver", "Primary"));
  if (!entry) return { embeds: [embed("Validación", "No hay contribuciones pendientes.")], components: [nav] };
  return {
    embeds: [embed(`Validación ${index + 1}/${total}`, `<@${entry.userId}> · **${KINDS[entry.kind as Kind]}** (+${entry.amount})\n${discordTime(entry.createdAt)}\n\n${entry.note ?? ""}`)],
    components: [row(button(`rew:approve:${entry.id}`, "Aprobar", "Success"), button(`rew:deny:${entry.id}`, "Rechazar", "Danger")), nav],
  };
}

export function registerRewardRoutes(): void {
  route("rew:contribute", "member", "reply", async ({ i, guild }) => {
    const { rewards } = await getSettings(guild.id);
    await i.editReply({ content: "¿Qué hiciste?", components: [row(select("rew:kind", "Tipo de contribución", SUBMITTABLE.map((k) => ({ value: k, label: `${KINDS[k]} (+${rewards[k]})` }))))] });
  });
  route("rew:kind", "member", "modal", async ({ i, values }) => {
    if (i.isModalSubmit()) return;
    await i.showModal(modal(`rew:submit:${values[0]}`, "Registrar contribución", [{ id: "note", label: "Describe y pega el enlace al mensaje", long: true, max: 800 }]));
  });
  route("rew:submit", "member", "reply", async ({ i, guild, member, args, field }) => {
    const entry = await submitContribution(guild.id, member.id, args[0] as Kind, field("note"));
    const staff = await findChannel(guild, "logs-staff");
    if (staff && "send" in staff) await staff.send({ embeds: [embed("Contribución por validar", `<@${member.id}> · ${KINDS[entry.kind as Kind]}`)], components: [row(button("rew:validate:0", "Revisar", "Primary"))], allowedMentions: { parse: [] } });
    await i.editReply(ok(`Registrada como #${entry.id}. Sumará cuando el equipo la valide.`));
  });
  route("rew:validate", "staff", "update", async (ctx) => {
    await ctx.i.editReply(await validationView(ctx, Number(ctx.args[0])));
  });
  for (const action of ["approve", "deny"] as const) {
    route(`rew:${action}`, "staff", "update", async (ctx) => {
      await reviewContribution(ctx.guild.id, Number(ctx.args[0]), ctx.member.id, action === "approve");
      await ctx.i.editReply(await validationView(ctx, 0));
    });
  }
  route("rew:ranking", "member", "reply", async ({ i, guild }) => {
    const { timezone } = await getSettings(guild.id);
    const table = await ranking(guild.id, weekKey(new Date(), timezone));
    await i.editReply({ embeds: [embed("Clasificación semanal", table.map((r, n) => `**${n + 1}.** <@${r.userId}> — ${r.points} pts`).join("\n") || "Todavía no hay puntos esta semana.")] });
  });
  route("rew:profile", "member", "reply", async ({ i, guild, member }) => {
    const { timezone } = await getSettings(guild.id);
    const week = weekKey(new Date(), timezone);
    const sum = async (extra: { weekKey?: string }) => (await db.pointsHistory.aggregate({ where: { guildId: guild.id, userId: member.id, status: "APPROVED", ...extra }, _sum: { amount: true } }))._sum.amount ?? 0;
    const position = (await ranking(guild.id, week, 1000)).findIndex((r) => r.userId === member.id);
    const pending = await db.pointsHistory.count({ where: { guildId: guild.id, userId: member.id, status: "PENDING" } });
    await i.editReply({ embeds: [embed("Tu perfil de puntos", `Esta semana: **${await sum({ weekKey: week })}**\nTotal: **${await sum({})}**\nPuesto: **${position < 0 ? "—" : position + 1}**\nPendientes de validar: **${pending}**`)] });
  });
  route("rew:history", "member", "reply", async ({ i, guild, member }) => {
    const list = await db.pointsHistory.findMany({ where: { guildId: guild.id, userId: member.id }, orderBy: { id: "desc" }, take: 15 });
    const state: Record<string, string> = { APPROVED: "✅", PENDING: "⏳", REJECTED: "❌" };
    await i.editReply({ embeds: [embed("Tu historial", list.map((e) => `${state[e.status]} #${e.id} ${KINDS[e.kind as Kind]} ${e.amount > 0 ? "+" : ""}${e.amount}${e.reversalOfId ? ` (revierte #${e.reversalOfId})` : ""} · ${discordTime(e.createdAt, "d")}`).join("\n") || "Sin movimientos.")] });
  });
  route("rew:prizes", "member", "reply", async ({ i, guild }) => {
    const list = await db.weeklyWinner.findMany({ where: { guildId: guild.id }, include: { claim: true }, orderBy: { id: "desc" }, take: 12 });
    const state: Record<string, string> = { PENDING: "por reclamar", CLAIMED: "reclamado", EXPIRED: "expirado" };
    await i.editReply({ embeds: [embed("Historial de premios", list.map((w) => `Semana ${w.weekKey}: <@${w.userId}> · ${w.points} pts · ${state[w.claim?.status ?? ""] ?? "—"}${w.tiedIds.length ? " · sorteo" : ""}`).join("\n") || "Aún no hay ganadores.")] });
  });
  route("rew:claim", "member", "modal", async ({ i, guild, member }) => {
    if (i.isModalSubmit()) return;
    if (!(await pendingClaim(guild.id, member.id))) throw new UserError("No tienes ningún premio pendiente.");
    await i.showModal(modal("rew:redeem", "Reclamar premio", [{ id: "url", label: "Enlace del TikTok a promocionar" }]));
  });
  route("rew:redeem", "member", "reply", async ({ i, guild, member, field }) => {
    const id = await redeemClaim(guild.id, member.id, async () => (await requestFeatured({ guildId: guild.id, userId: member.id, url: field("url"), type: "WEEKLY_WINNER", consented: true, requestedBy: member.id })).id);
    await sendApprovalRequest(guild, await db.promotion.findUniqueOrThrow({ where: { id } }));
    await i.editReply(ok("Premio reclamado. El equipo aprobará la publicación."));
  });

  // Administración
  route("rew:close", "admin", "update", async ({ i }) => {
    await i.editReply({
      embeds: [embed("Cerrar la semana anterior", "Normalmente se hace solo el lunes a las 00:00. Si ya se cerró, no se duplica nada.")],
      components: rows(button("rew:doclose", "Confirmar cierre", "Danger"), button("ctl:page:rew", "Cancelar")),
    });
  });
  route("rew:doclose", "admin", "update", async ({ i, guild }) => {
    const { timezone } = await getSettings(guild.id);
    const result = await closeWeek(guild.id, previousWeekKey(new Date(), timezone));
    await notifyWinners(guild);
    await i.editReply(ok(result.alreadyClosed ? "Esa semana ya estaba cerrada (o el módulo está desactivado)." : result.winner ? `Ganador: <@${result.winner.userId}> con ${result.winner.points} puntos.` : "Semana cerrada sin participantes."));
  });
  route("rew:reverse", "admin", "modal", async ({ i }) => {
    if (i.isModalSubmit()) return;
    await i.showModal(modal("rew:doreverse", "Revertir puntos", [{ id: "id", label: "Número del movimiento" }, { id: "note", label: "Motivo", long: true }]));
  });
  route("rew:doreverse", "admin", "reply", async ({ i, guild, member, field }) => {
    await reverseEntry(guild.id, Number(field("id").replace("#", "")) || 0, member.id, field("note"));
    await i.editReply(ok("Añadí un movimiento compensatorio."));
  });
}
