import { ChannelType, Events, MessageFlags, type Client, type Guild } from "discord.js";
import { channelId, findChannel, findRole } from "../bot/context.js";
import { dispatch } from "../bot/router.js";
import { runCommand } from "../commands/index.js";
import { db } from "../database/client.js";
import { getSettings, isInstalled } from "../services/settings.js";
import { logger } from "../utils/logger.js";
import { button, embed, fail, row } from "../utils/ui.js";
import { syncBooster } from "../modules/boosters/handlers.js";
import { setBoostState } from "../modules/boosters/service.js";
import { onUploadMessage } from "../modules/promotions/handlers.js";
import { sendApprovalRequest } from "../modules/promotions/ui.js";
import { answerConsent } from "../modules/promotions/service.js";
import { onAuditEntry, onJoin, screenMessage } from "../modules/security/handlers.js";
import { setupPanel } from "../modules/setup/handlers.js";
import { onTicketMessage } from "../modules/tickets/handlers.js";
import { withChannelLinks } from "../modules/tutorials/content.js";

export function registerEvents(client: Client, allowed: (guildId: string) => boolean): void {
  const guard = (name: string, fn: () => Promise<unknown>) => void fn().catch((error) => logger.error({ err: error, event: name }, "Error en evento"));

  client.on(Events.InteractionCreate, (i) =>
    guard("interaction", async () => {
      if (!i.isChatInputCommand() && !i.isButton() && !i.isAnySelectMenu() && !i.isModalSubmit()) return;
      // Botones enviados por mensaje privado (consentimiento del creador)
      if (!i.inGuild() && i.isButton() && i.customId.startsWith("dm:consent:")) {
        const [, , guildId, id, answer] = i.customId.split(":");
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        const guild = client.guilds.cache.get(guildId!);
        try {
          if (!guild) throw new Error("Servidor no disponible");
          const promotion = await answerConsent(guild.id, Number(id), i.user.id, answer === "yes");
          if (answer === "yes") await sendApprovalRequest(guild, promotion);
          await i.editReply({ content: answer === "yes" ? "Gracias. El equipo revisará la promoción." : "Entendido, no se publicará." });
          await i.message.edit({ components: [] });
        } catch (error) {
          await i.editReply(fail(error instanceof Error ? error.message : "No se pudo registrar tu respuesta."));
        }
        return;
      }
      if (!i.inCachedGuild() || !allowed(i.guildId)) return;
      if (i.isChatInputCommand()) await runCommand(i, i.guild, i.member);
      else await dispatch(i, i.guild, i.member);
    }),
  );

  client.on(Events.MessageCreate, (message) =>
    guard("message", async () => {
      if (!message.inGuild() || !allowed(message.guildId)) return;
      await onTicketMessage(message);
      if (message.author.bot || message.system) return;
      if (await screenMessage(message)) return;
      // Sin Message Content el contenido llega vacío y no se toca el mensaje
      if (message.content) await onUploadMessage(message);
    }),
  );
  client.on(Events.MessageUpdate, (_old, message) =>
    guard("messageUpdate", async () => {
      if (!message.inGuild() || !allowed(message.guildId) || message.partial) return;
      await onTicketMessage(message);
      if (!message.author.bot) await screenMessage(message);
    }),
  );

  client.on(Events.GuildMemberAdd, (member) =>
    guard("memberAdd", async () => {
      if (!allowed(member.guild.id)) return;
      await db.user.upsert({
        where: { guildId_userId: { guildId: member.guild.id, userId: member.id } },
        create: { guildId: member.guild.id, userId: member.id, joinedAt: member.joinedAt },
        update: { joinedAt: member.joinedAt },
      });
      await onJoin(member);
      const settings = await getSettings(member.guild.id);
      if (!(await isInstalled(member.guild.id)) || !settings.modules.welcome || member.user.bot) return;
      const channel = await findChannel(member.guild, "bienvenida");
      if (!channel || !("send" in channel)) return;
      // Un único mensaje en el canal, sin mensajes privados
      const text = await withChannelLinks(member.guild.id, `Lee <#reglas>, verifícate en <#verificacion>, elige roles en <#panel-de-roles> y publica en <#subir-tiktok>. Guía completa en <#como-funciona>.`);
      await channel.send({ content: `¡Hola ${member}!`, embeds: [embed("Bienvenida", text)], components: [row(button("tut:show:como-funciona", "Empezar", "Primary"))], allowedMentions: { users: [member.id] } });
      if (!settings.modules.verification) {
        const role = await findRole(member.guild, "member");
        if (role) await member.roles.add(role);
      }
    }),
  );
  client.on(Events.GuildMemberUpdate, (before, after) =>
    guard("memberUpdate", async () => {
      if (!allowed(after.guild.id)) return;
      if (before.partial || before.premiumSinceTimestamp !== after.premiumSinceTimestamp) await syncBooster(after);
    }),
  );
  client.on(Events.GuildMemberRemove, (member) =>
    guard("memberRemove", async () => {
      if (allowed(member.guild.id)) await setBoostState(member.guild.id, member.id, null);
    }),
  );
  client.on(Events.GuildAuditLogEntryCreate, (entry, guild) =>
    guard("auditLog", async () => {
      if (allowed(guild.id)) await onAuditEntry(entry, guild);
    }),
  );

  client.on(Events.GuildCreate, (guild) => guard("guildCreate", async () => allowed(guild.id) && (await offerSetup(guild))));
  client.on(Events.Error, (error) => logger.error({ err: error }, "Error del cliente de Discord"));
  client.on(Events.ShardDisconnect, (event, shard) => logger.warn({ code: event.code, shard }, "Desconectado de Discord"));
  client.on(Events.ShardReconnecting, (shard) => logger.warn({ shard }, "Reconectando con Discord"));
  client.on(Events.ShardResume, (shard) => logger.info({ shard }, "Conexión con Discord reanudada"));
}

/** Al invitar el bot: panel en un canal privado o, si no hay, mensaje al propietario. */
export async function offerSetup(guild: Guild): Promise<void> {
  const state = await db.serverSettings.findUnique({ where: { guildId: guild.id } });
  if (state?.installedAt || (await channelId(guild.id, "panel-de-configuracion"))) return;
  if (await db.panelMessage.findUnique({ where: { guildId_key: { guildId: guild.id, key: "setup-offer" } } })) return;
  const hidden = guild.channels.cache.find(
    (c) => c.type === ChannelType.GuildText && !c.permissionsFor(guild.roles.everyone).has("ViewChannel") && c.permissionsFor(guild.members.me!).has(["ViewChannel", "SendMessages", "EmbedLinks"]),
  );
  const sent = hidden?.type === ChannelType.GuildText ? await hidden.send(setupPanel()).catch(() => null) : null;
  if (sent) {
    await db.panelMessage.create({ data: { guildId: guild.id, key: "setup-offer", channelId: sent.channelId, messageId: sent.id } });
    return;
  }
  const owner = await guild.fetchOwner().catch(() => null);
  // Los botones de un mensaje privado no tienen servidor: se indica el comando
  await owner?.send({ embeds: [embed("⚙️ TikTok Growth está listo", `Escribe **/setup** en **${guild.name}** y pulsa CONFIGURAR SERVIDOR.`)] }).catch(() => logger.info({ guildId: guild.id }, "Usa /setup para configurar el servidor"));
}
