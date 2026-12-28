/** Router central: customId "modulo:accion:param". Sin estado en memoria, así sobrevive a reinicios. */
import {
  ButtonStyle,
  MessageFlags,
  type ButtonInteraction,
  type Interaction,
  type StringSelectMenuInteraction,
} from "discord.js";
import { db } from "../db/client.js";
import { resourceId } from "../db/resources.js";
import { handleCommand } from "../commands/index.js";
import { audit } from "../modules/logs/audit.js";
import { answerCaptcha, reviewMember, startVerification } from "../modules/verify/handlers.js";
import { runSetup } from "../setup/runner.js";
import { logger } from "../utils/logger.js";
import { Level } from "../utils/permissions.js";
import { createRateLimit } from "../utils/queue.js";
import { button, embed, row } from "../utils/ui.js";
import type { Context } from "./context.js";

type Button = ButtonInteraction<"cached">;
const ephemeral = { flags: MessageFlags.Ephemeral } as const;
const allow = createRateLimit(5, 5000);

async function toggleAlerts(interaction: Button, [which]: string[]) {
  await interaction.deferReply(ephemeral);
  const { guildId, member } = interaction;
  const roles = {
    crecedores: await resourceId(guildId, "role:crecedores"),
    avisos: await resourceId(guildId, "role:avisos"),
  };
  if (!(await resourceId(guildId, "role:verificado").then((id) => id && member.roles.cache.has(id)))) {
    return interaction.editReply("Primero verifícate en 🔐・ᴠᴇʀɪꜰɪᴄᴀʀ.");
  }
  const id = which === "crecedores" || which === "avisos" ? roles[which] : undefined;
  if (which && !id) return interaction.editReply("Ese rol no existe. Pide al staff que use /reparar.");
  if (id) {
    const had = member.roles.cache.has(id);
    await (had ? member.roles.remove(id) : member.roles.add(id));
    return interaction.editReply(had ? "Aviso desactivado." : "Aviso activado.");
  }
  return interaction.editReply({
    content: "Pulsa para activar o desactivar cada aviso.",
    components: [
      row(button("panel:alerts:crecedores", "🎬 Videos nuevos"), button("panel:alerts:avisos", "📢 Avisos generales")),
    ],
  });
}

async function controlMenu(interaction: StringSelectMenuInteraction<"cached">, context: Context) {
  await interaction.deferReply(ephemeral);
  const { guild, member, user } = interaction;
  if ((await context.levelOf(member)) < Level.Admin)
    return interaction.editReply("Solo Owner y Admin pueden usar NOX CONTROL.");
  const choice = interaction.values[0];
  if (choice === "repair") {
    const report = await runSetup(guild, context.env);
    await audit(guild, "reparar_servidor", { actorId: user.id, text: `<@${user.id}> reparó el servidor.` });
    return interaction.editReply(
      `Listo. Creados: ${report.created.length} · Reparados: ${report.repaired.length} · Avisos: ${report.problems.length}`,
    );
  }
  if (choice === "verification") {
    const on = (await db.guildConfig.findUnique({ where: { guildId: guild.id } }))?.unverifiedKick ?? false;
    return interaction.editReply({
      embeds: [
        embed(
          "Verificación",
          `Expulsión de quien no se verifique en 24 h: **${on ? "activada" : "desactivada"}**.\nSolo afecta a quienes entren después de activarla.`,
        ),
      ],
      components: [
        row(button(`control:kick:${on ? "off" : "on"}`, on ? "Desactivar" : "Activar", ButtonStyle.Primary)),
      ],
    });
  }
  context.refreshControl(guild);
  return interaction.editReply("Resumen actualizándose.");
}

async function setKick(interaction: Button, [state]: string[], context: Context) {
  await interaction.deferUpdate();
  const { guild, member, user } = interaction;
  if ((await context.levelOf(member)) < Level.Admin) return;
  const on = state === "on";
  await db.guildConfig.update({
    where: { guildId: guild.id },
    data: { unverifiedKick: on, kickEnabledAt: on ? new Date() : null },
  });
  await audit(guild, "config_expulsion", {
    actorId: user.id,
    text: `<@${user.id}> ${on ? "activó" : "desactivó"} la expulsión a las 24 h.`,
  });
  context.refreshControl(guild);
  await interaction.editReply({
    content: on ? "Expulsión activada." : "Expulsión desactivada.",
    embeds: [],
    components: [],
  });
}

export async function route(interaction: Interaction, context: Context) {
  if (!interaction.inCachedGuild() || interaction.guildId !== context.env.GUILD_ID) return;
  const started = Date.now();
  const name = interaction.isChatInputCommand()
    ? `/${interaction.commandName}`
    : "customId" in interaction
      ? interaction.customId
      : "otro";
  try {
    if (interaction.isChatInputCommand()) await handleCommand(interaction, context);
    else if (interaction.isStringSelectMenu() && interaction.customId === "control:menu")
      await controlMenu(interaction, context);
    else if (interaction.isButton()) {
      if (!allow(interaction.user.id))
        return void (await interaction.reply({ content: "Vas muy rápido. Espera unos segundos.", ...ephemeral }));
      const [module, action, ...params] = interaction.customId.split(":");
      if (module === "verify" && action === "start") await startVerification(interaction);
      else if (module === "verify" && action === "pick") await answerCaptcha(interaction, params, context);
      else if (module === "review") await reviewMember(interaction, [action!, ...params], context);
      else if (module === "panel" && action === "alerts") await toggleAlerts(interaction, params);
      else if (module === "panel" && action === "help") {
        await interaction.reply({
          content: "«Mis avisos» activa o quita notificaciones. Si algo falla, escribe al staff.",
          ...ephemeral,
        });
      } else if (module === "control" && action === "kick") await setKick(interaction, params, context);
      else await interaction.reply({ content: "Ese botón ya no está disponible.", ...ephemeral });
    }
    logger.info(
      {
        module: "interaction",
        event: name,
        guildId: interaction.guildId,
        userId: interaction.user.id,
        duration: Date.now() - started,
      },
      "ok",
    );
  } catch (error) {
    logger.error(
      { module: "interaction", event: name, guildId: interaction.guildId, userId: interaction.user.id, err: error },
      "Fallo al atender",
    );
    if (!interaction.isRepliable()) return;
    const content = "Algo falló. Inténtalo de nuevo; si sigue, avisa al staff para que use /reparar.";
    await (
      interaction.deferred || interaction.replied
        ? interaction.followUp({ content, ...ephemeral })
        : interaction.reply({ content, ...ephemeral })
    ).catch(() => undefined);
  }
}
