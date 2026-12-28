import type { Guild } from "discord.js";
import { db } from "../../database/client.js";
import { audit } from "../../services/audit.js";
import { getSettings, MODULE_NAMES, type ModuleName } from "../../services/settings.js";
import { databaseOk } from "../../database/client.js";
import { logger } from "../../utils/logger.js";
import { publishAllPanels, publishPanel } from "../panels/publisher.js";
import { discordGateway } from "../setup/discordGateway.js";
import { install, planInstall } from "../setup/installer.js";
import { intentState } from "../../bot/intents.js";

export interface Diagnosis {
  problems: string[];
  notes: string[];
}

export async function diagnose(guild: Guild): Promise<Diagnosis> {
  const problems: string[] = [];
  const notes: string[] = [];
  if (!(await databaseOk())) problems.push("PostgreSQL no responde.");
  if (!guild.client.isReady()) problems.push("Sin conexión con Discord.");
  const plan = await planInstall(discordGateway(guild));
  for (const p of plan.missingPermissions) (p.optional ? notes : problems).push(`Falta el permiso ${p.perm}: ${p.reason}.`);
  if (plan.createChannels.length) problems.push(`Canales que faltan: ${plan.createChannels.join(", ")}.`);
  if (plan.createRoles.length) problems.push(`Roles que faltan: ${plan.createRoles.join(", ")}.`);
  if (plan.everyoneRemove.length) problems.push(`@everyone tiene permisos peligrosos: ${plan.everyoneRemove.join(", ")}.`);
  const roles = await db.roleConfig.findMany({ where: { guildId: guild.id } });
  const me = guild.members.me!;
  for (const row of roles) {
    const role = guild.roles.cache.get(row.roleId);
    if (role && role.position >= me.roles.highest.position) problems.push(`El rol ${role.name} está por encima del rol del bot.`);
  }
  if (!intentState.members) problems.push("Activa «Server Members Intent» en el Developer Portal (bienvenidas, Boosters y anti-raid) y reinicia.");
  if (!intentState.content) problems.push("Activa «Message Content Intent» en el Developer Portal (enlaces en #subir-tiktok, anti-spam, transcripciones) y reinicia.");
  const failed = await db.scheduledJob.findMany({ where: { lastError: { not: null } } });
  for (const job of failed) problems.push(`Tarea ${job.name} falló: ${job.lastError!.slice(0, 150)}`);
  const settings = await getSettings(guild.id);
  notes.push(`Módulos activos: ${(Object.keys(MODULE_NAMES) as ModuleName[]).filter((m) => settings.modules[m]).map((m) => MODULE_NAMES[m]).join(", ") || "ninguno"}.`);
  return { problems, notes };
}

/** Recrea solo lo que el bot había creado y desapareció, y los paneles borrados. Nunca elimina. */
export async function selfHeal(guild: Guild): Promise<void> {
  const state = await db.serverSettings.findUnique({ where: { guildId: guild.id } });
  if (!state?.installedAt) return;
  const gateway = discordGateway(guild);
  const plan = await planInstall(gateway);
  if (plan.createChannels.length || plan.createRoles.length) {
    logger.warn({ channels: plan.createChannels, roles: plan.createRoles }, "Configuración incompleta, reparando");
    const report = await install(gateway, { actorId: null, fixEveryone: false });
    await publishAllPanels(guild);
    await audit({
      guildId: guild.id,
      action: "Autorreparación",
      result: report.ok ? "OK" : "ERROR",
      context: { canales: plan.createChannels, roles: plan.createRoles, errores: report.errors.slice(0, 3) },
      channel: "logs-staff",
    });
  } else {
    const result = await publishAllPanels(guild);
    if (result.created) await audit({ guildId: guild.id, action: "Autorreparación", context: { panelesRestaurados: result.created }, channel: "logs-staff" });
  }
  await publishPanel(guild, "status");
}
