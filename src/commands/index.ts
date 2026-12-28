import { MessageFlags, type ChatInputCommandInteraction } from "discord.js";
import { databaseAlive } from "../db/client.js";
import type { Context } from "../interactions/context.js";
import { audit } from "../modules/logs/audit.js";
import { memberPanel } from "../panels/panels.js";
import { runSetup } from "../setup/runner.js";
import { Level } from "../utils/permissions.js";

const ephemeral = { flags: MessageFlags.Ephemeral } as const;

export async function handleCommand(interaction: ChatInputCommandInteraction<"cached">, context: Context) {
  const { commandName, guild, member, user } = interaction;
  if (commandName === "panel") return interaction.reply({ ...memberPanel(), ...ephemeral });
  if (commandName === "help") {
    return interaction.reply({
      content: "Verifícate, lee 📜・ɪɴꜰᴏ y usa ✨・ᴘᴀɴᴇʟ. Ejemplo: «Mis avisos» → «Videos nuevos».",
      ...ephemeral,
    });
  }
  await interaction.deferReply(ephemeral);
  if (commandName === "status") {
    const database = await databaseAlive();
    return interaction.editReply(
      `Discord: ${interaction.client.ws.ping} ms · Base de datos: ${database ? "bien" : "sin conexión"}`,
    );
  }
  const needed = commandName === "setup" ? Level.Owner : Level.Admin;
  if ((await context.levelOf(member)) < needed) {
    return interaction.editReply(
      needed === Level.Owner ? "Solo el Owner puede usar /setup." : "Solo Owner y Admin pueden usar /reparar.",
    );
  }
  const report = await runSetup(guild, context.env);
  await audit(guild, commandName, { actorId: user.id, text: `<@${user.id}> ejecutó /${commandName}.` });
  return interaction.editReply(
    `Setup completado. Creados: ${report.created.length} · Reparados: ${report.repaired.length}\n${report.problems.join("\n")}`.slice(
      0,
      1900,
    ),
  );
}
