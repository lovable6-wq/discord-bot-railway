import { ButtonStyle, MessageFlags, type ButtonInteraction, type GuildMember } from "discord.js";
import { COLORS, VERIFY } from "../../config/constants.js";
import { db } from "../../db/client.js";
import { resourceId } from "../../db/resources.js";
import { button, embed, row } from "../../utils/ui.js";
import { Level } from "../../utils/permissions.js";
import { audit } from "../logs/audit.js";
import type { Context } from "../../interactions/context.js";
import { afterFailure, reviewReason, shuffled } from "./rules.js";

const ephemeral = { flags: MessageFlags.Ephemeral } as const;

async function rolesFor(guildId: string) {
  const ids = [await resourceId(guildId, "role:verificado"), await resourceId(guildId, "role:miembro")];
  if (!ids[0]) throw new Error("Falta el rol verificado; usa /reparar.");
  return ids.filter((id): id is string => Boolean(id));
}

async function grant(member: GuildMember, actorId?: string) {
  await member.roles.add(await rolesFor(member.guild.id), "Verificación");
  const where = { guildId_userId: { guildId: member.guild.id, userId: member.id } };
  await db.member.upsert({
    where,
    create: {
      guildId: member.guild.id,
      userId: member.id,
      verifiedAt: new Date(),
      reviewStatus: actorId ? "approved" : null,
    },
    update: {
      verifiedAt: new Date(),
      attempts: 0,
      captchaAnswer: null,
      lockedUntil: null,
      reviewStatus: actorId ? "approved" : null,
    },
  });
  await member
    .send({
      embeds: [
        embed(
          "Ya estás dentro",
          "1. Lee las reglas en 📜・ɪɴꜰᴏ.\n2. Activa los avisos en ✨・ᴘᴀɴᴇʟ.\n3. Prepara tu primer video de TikTok.",
          COLORS.ok,
        ),
      ],
    })
    .catch(() => undefined);
}

export async function startVerification(interaction: ButtonInteraction<"cached">) {
  await interaction.deferReply(ephemeral);
  const { guildId, user, member } = interaction;
  const verifiedRole = await resourceId(guildId, "role:verificado");
  if (verifiedRole && member.roles.cache.has(verifiedRole)) return interaction.editReply("Ya estás verificado.");

  const record = await db.member.findUnique({ where: { guildId_userId: { guildId, userId: user.id } } });
  if (record?.lockedUntil && record.lockedUntil > new Date()) {
    return interaction.editReply(
      `Demasiados fallos. Vuelve a intentarlo <t:${Math.ceil(record.lockedUntil.getTime() / 1000)}:R>.`,
    );
  }
  if (record?.reviewStatus === "pending") return interaction.editReply("Tu acceso está en revisión por el staff.");

  await db.member.upsert({
    where: { guildId_userId: { guildId, userId: user.id } },
    create: { guildId, userId: user.id, captchaAnswer: VERIFY.target },
    update: { captchaAnswer: VERIFY.target },
  });
  const choices = shuffled(VERIFY.emojis).map((emoji) => button(`verify:pick:${emoji}`, emoji));
  return interaction.editReply({ content: `Pulsa el emoji ${VERIFY.target}`, components: [row(...choices)] });
}

export async function answerCaptcha(interaction: ButtonInteraction<"cached">, [emoji]: string[], context: Context) {
  await interaction.deferUpdate();
  const { guild, user, member } = interaction;
  const where = { guildId_userId: { guildId: guild.id, userId: user.id } };
  const record = await db.member.findUnique({ where });
  const done = (content: string) => interaction.editReply({ content, components: [] });
  if (!record?.captchaAnswer) return done("Este intento caducó. Pulsa «Verificarme» otra vez.");

  // Consumir el captcha de forma atómica evita que un doble clic cuente dos veces.
  const claimed = await db.member.updateMany({
    where: { guildId: guild.id, userId: user.id, captchaAnswer: record.captchaAnswer },
    data: { captchaAnswer: null },
  });
  if (!claimed.count) return;

  if (emoji !== record.captchaAnswer) {
    const next = afterFailure(record.attempts);
    await db.member.update({ where, data: { attempts: next.attempts, lockedUntil: next.lockedUntil } });
    await audit(guild, next.lockedUntil ? "verificacion_bloqueada" : "verificacion_fallida", {
      userId: user.id,
      detail: { attempt: record.attempts + 1 },
      text: `<@${user.id}> falló el captcha (intento ${record.attempts + 1}).`,
    });
    return done(
      next.lockedUntil
        ? "Tres fallos: espera 10 minutos."
        : `Ese no era. Pulsa «Verificarme» otra vez (te quedan ${next.left}).`,
    );
  }

  const reason = reviewReason({
    createdTimestamp: user.createdTimestamp,
    hasAvatar: Boolean(user.avatar),
    name: `${user.username} ${member.displayName}`,
  });
  if (reason) {
    const channelId = await resourceId(guild.id, "channel:control");
    const channel = channelId ? await guild.channels.fetch(channelId) : null;
    if (!channel?.isTextBased()) return done("No puedo enviar tu revisión ahora. Avisa al staff.");
    await db.member.update({ where, data: { reviewStatus: "pending" } });
    await channel.send({
      embeds: [embed("Revisión de verificación", `<@${user.id}> (${user.username})\nMotivo: ${reason}`, COLORS.warn)],
      components: [
        row(
          button(`review:approve:${user.id}`, "Aprobar", ButtonStyle.Primary),
          button(`review:reject:${user.id}`, "Rechazar"),
          button(`review:kick:${user.id}`, "Expulsar"),
        ),
      ],
      allowedMentions: { parse: [] },
    });
    await audit(guild, "verificacion_revision", { userId: user.id, text: `<@${user.id}> pasa a revisión: ${reason}.` });
    return done("El staff revisará tu acceso pronto.");
  }

  await grant(member);
  await audit(guild, "verificacion_ok", {
    userId: user.id,
    detail: { attempt: record.attempts + 1 },
    text: `<@${user.id}> se verificó.`,
  });
  context.refreshControl(guild);
  return done("Listo, ya tienes acceso.");
}

export async function reviewMember(
  interaction: ButtonInteraction<"cached">,
  [decision, userId]: string[],
  context: Context,
) {
  await interaction.deferReply(ephemeral);
  const { guild, user } = interaction;
  if ((await context.levelOf(interaction.member)) < Level.Mod)
    return interaction.editReply("Solo el staff puede revisar.");

  // Solo un moderador puede resolver cada revisión.
  const claimed = await db.member.updateMany({
    where: { guildId: guild.id, userId, reviewStatus: "pending" },
    data: { reviewStatus: decision === "approve" ? "approved" : "rejected" },
  });
  if (!claimed.count) return interaction.editReply("Esta revisión ya estaba resuelta.");

  const target = await guild.members.fetch(userId!).catch(() => null);
  try {
    if (target && decision === "approve") await grant(target, user.id);
    if (target && decision === "kick") {
      if ((await context.levelOf(target)) >= (await context.levelOf(interaction.member)))
        throw new Error("No puedes expulsar a alguien con tu rango o superior.");
      await target.kick(`Verificación rechazada por ${user.username}`);
    }
  } catch (error) {
    await db.member.updateMany({ where: { guildId: guild.id, userId }, data: { reviewStatus: "pending" } });
    throw error;
  }
  const label = { approve: "aprobado", reject: "rechazado", kick: "expulsado" }[
    decision as "approve" | "reject" | "kick"
  ];
  await audit(guild, "verificacion_resuelta", {
    userId,
    actorId: user.id,
    text: `<@${userId}> ${label} por <@${user.id}>.`,
  });
  await interaction.message.edit({
    embeds: [embed("Revisión resuelta", `<@${userId}> ${label} por <@${user.id}>.`)],
    components: [],
  });
  context.refreshControl(guild);
  return interaction.editReply(target ? `Hecho: ${label}.` : "Esa persona ya no está en el servidor.");
}
