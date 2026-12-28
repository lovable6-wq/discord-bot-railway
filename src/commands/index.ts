import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction, type Guild, type GuildMember } from "discord.js";
import { requireLevel, type Level } from "../bot/context.js";
import { handleError } from "../bot/router.js";
import { audit } from "../services/audit.js";
import { button, embed, ok, rows } from "../utils/ui.js";
import { controlHome } from "../modules/panels/control.js";
import { publishAllPanels, NAV_BUTTONS } from "../modules/panels/publisher.js";
import { statusEmbed } from "../modules/maintenance/status.js";
import { getLevel, LEVELS } from "../modules/security/service.js";
import { setupPanel } from "../modules/setup/handlers.js";
import { discordGateway } from "../modules/setup/discordGateway.js";
import { install } from "../modules/setup/installer.js";

interface Command {
  level: Level;
  data: SlashCommandBuilder;
  run: (i: ChatInputCommandInteraction, guild: Guild, member: GuildMember) => Promise<unknown>;
}

const command = (name: string, description: string, level: Level, run: Command["run"]): Command => {
  const data = new SlashCommandBuilder().setName(name).setDescription(description).setContexts(0);
  // Oculta los comandos de administración a quien no puede gestionar el servidor
  if (level === "admin") data.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);
  return { level, data, run };
};

export const COMMANDS: Command[] = [
  command("setup", "Abrir la configuración inicial", "admin", (i) => i.editReply(setupPanel())),
  command("panel", "Abrir Growth Control", "admin", async (i, guild) => i.editReply(await controlHome(guild))),
  command("help", "Mostrar ayuda", "member", (i) => i.editReply({ embeds: [embed("Ayuda", "Elige un tema. Casi todo se hace con los botones de los paneles.\n\n`/status` estado · `/panel` y `/setup` para administradores.")], components: NAV_BUTTONS() })),
  command("status", "Mostrar el estado del bot", "member", async (i, guild) => i.editReply({ embeds: [await statusEmbed(guild)] })),
  command("sync", "Sincronizar canales, roles y paneles", "admin", async (i, guild, member) => {
    const report = await install(discordGateway(guild), { actorId: member.id });
    const panels = await publishAllPanels(guild);
    await audit({ guildId: guild.id, actorId: member.id, action: "Sincronización", result: report.ok ? "OK" : "ERROR", channel: "logs-staff" });
    const errors = [...report.errors, ...panels.errors];
    await i.editReply(ok(`Roles creados: ${report.createRoles.length && report.ok ? report.createRoles.length : 0}. Paneles: ${panels.created} nuevos, ${panels.updated} actualizados.${errors.length ? `\n\n**Errores:**\n${errors.join("\n").slice(0, 1500)}` : ""}`));
  }),
  command("emergency", "Gestionar el modo de emergencia", "admin", async (i, guild) => {
    await i.editReply({
      embeds: [embed("🚨 Emergencia", `Nivel actual: **${LEVELS[await getLevel(guild.id)]}**. Emergencia pausa las publicaciones.`)],
      components: rows(button("sec:level:EMERGENCY", "Activar emergencia", "Danger"), button("sec:level:NORMAL", "Volver a normal", "Success")),
    });
  }),
];

export async function runCommand(i: ChatInputCommandInteraction, guild: Guild, member: GuildMember): Promise<void> {
  const found = COMMANDS.find((c) => c.data.name === i.commandName);
  if (!found) return;
  try {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    await requireLevel(member, found.level);
    await found.run(i, guild, member);
  } catch (error) {
    await handleError(i, error, guild.id, member.id);
  }
}
