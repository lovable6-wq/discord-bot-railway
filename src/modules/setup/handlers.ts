import type { Guild } from "discord.js";
import { route } from "../../bot/router.js";
import { button, embed, row, rows, COLORS } from "../../utils/ui.js";
import { publishAllPanels } from "../panels/publisher.js";
import { reconcileBoosters } from "../boosters/handlers.js";
import { intentState } from "../../bot/intents.js";
import { logger } from "../../utils/logger.js";
import { discordGateway } from "./discordGateway.js";
import { install, planInstall } from "./installer.js";

export const setupPanel = () => ({
  embeds: [embed("⚙️ Instalación de TikTok Growth", "Creo solo lo que falte: categorías, canales, roles, permisos, paneles y tutoriales. No borro nada.\n\nAntes de hacer cambios verás el plan.")],
  components: [row(button("setup:plan", "CONFIGURAR SERVIDOR", "Primary"))],
});

const list = (items: string[]) => (items.length ? items.join(", ").slice(0, 1000) : "ninguno");

export async function runSetup(guild: Guild, actorId: string, applyToExisting: boolean) {
  const report = await install(discordGateway(guild), { actorId, applyToExisting });
  const panels = report.missingPermissions.some((p) => !p.optional) ? { created: 0, updated: 0, errors: [] } : await publishAllPanels(guild);
  if (intentState.members) await reconcileBoosters(guild).catch((error) => logger.warn({ err: error }, "No pude revisar los Boosters"));
  const errors = [...report.errors, ...panels.errors];
  const card = embed(errors.length ? "⚠️ Instalación con problemas" : "✅ Instalación completa", undefined, errors.length ? COLORS.warn : COLORS.ok).addFields(
    { name: "Roles creados", value: String(errors.length && report.missingPermissions.some((p) => !p.optional) ? 0 : report.createRoles.length), inline: true },
    { name: "Canales creados", value: String(report.missingPermissions.some((p) => !p.optional) ? 0 : report.createChannels.length), inline: true },
    { name: "Paneles", value: `${panels.created} nuevos, ${panels.updated} actualizados`, inline: true },
  );
  const optional = report.missingPermissions.filter((p) => p.optional).map((p) => `${p.perm}: ${p.reason}`);
  if (errors.length) card.addFields({ name: "Errores", value: errors.join("\n").slice(0, 1000) });
  if (report.warnings.length) card.addFields({ name: "Avisos", value: report.warnings.join("\n").slice(0, 1000) });
  if (optional.length) card.addFields({ name: "Permisos opcionales que faltan", value: optional.join("\n").slice(0, 1000) });
  if (!intentState.members || !intentState.content) card.addFields({ name: "Developer Portal", value: "Activa «Server Members Intent» y «Message Content Intent» y reinicia el bot para usar todas las funciones." });
  return { embeds: [card], components: [row(button("ctl:open", "Abrir Growth Control", "Primary"), button("setup:plan", "Volver a comprobar"))] };
}

export function registerSetupRoutes(): void {
  route("setup:plan", "admin", "update", async ({ i, guild }) => {
    const plan = await planInstall(discordGateway(guild));
    const required = plan.missingPermissions.filter((p) => !p.optional);
    const card = embed("Plan de instalación").addFields(
      { name: "Roles a crear", value: list(plan.createRoles) },
      { name: "Canales a crear", value: list(plan.createChannels.map((c) => `#${c}`)) },
      { name: "Roles y canales que ya existen y reutilizaré", value: `${plan.adoptRoles.length} roles, ${plan.adoptChannels.length} canales` },
      { name: "Permisos que quitaré a @everyone", value: list(plan.everyoneRemove) },
    );
    if (plan.missingPermissions.length) {
      card.addFields({ name: required.length ? "❌ Faltan permisos" : "Permisos opcionales que faltan", value: plan.missingPermissions.map((p) => `• **${p.perm}** — ${p.reason}${p.optional ? " (opcional)" : ""}`).join("\n").slice(0, 1000) });
    }
    await i.editReply({
      embeds: [card],
      components: rows(
        button("setup:run:keep", "Confirmar instalación", "Success", required.length > 0),
        ...(plan.adoptChannels.length ? [button("setup:run:apply", "Instalar y aplicar permisos a canales existentes", "Danger", required.length > 0)] : []),
        button("setup:cancel", "Cancelar"),
      ),
    });
  });
  route("setup:run", "admin", "update", async ({ i, guild, member, args }) => {
    await i.editReply({ embeds: [embed("Instalando…", "Puede tardar un par de minutos.")], components: [] });
    await i.editReply(await runSetup(guild, member.id, args[0] === "apply"));
  });
  route("setup:cancel", "admin", "update", async ({ i }) => {
    await i.editReply({ embeds: [embed("Cancelado", "No hice ningún cambio.")], components: [] });
  });
}
