import { findRole } from "../../bot/context.js";
import { route } from "../../bot/router.js";
import { ROLES, SELF_ROLES } from "../../config/blueprint.js";
import { db } from "../../database/client.js";
import { audit } from "../../services/audit.js";
import { UserError } from "../../utils/errors.js";
import { discordTime } from "../../utils/time.js";
import { embed, ok } from "../../utils/ui.js";

export function registerRoleRoutes(): void {
  route("roles:verify", "member", "reply", async ({ i, guild, member }) => {
    const roles = [await findRole(guild, "verified"), await findRole(guild, "member")].filter((r) => r !== null);
    if (!roles.length) throw new UserError("La verificación aún no está configurada. Avisa a un administrador.");
    await member.roles.add(roles, "Verificación");
    await audit({ guildId: guild.id, actorId: member.id, action: "Rol asignado", resource: "verified" });
    await i.editReply(ok("Ya estás verificado. Elige tus avisos en el panel de roles y consulta la guía."));
  });

  route("roles:toggle", "member", "reply", async ({ i, guild, member, args }) => {
    const key = args[0]!;
    // Lista cerrada: desde un botón nunca se puede obtener un rol de equipo
    if (!(SELF_ROLES as readonly string[]).includes(key)) throw new UserError("Ese rol no es autoasignable.");
    const role = await findRole(guild, key);
    if (!role) throw new UserError("Ese rol no está configurado.");
    const has = member.roles.cache.has(role.id);
    await (has ? member.roles.remove(role) : member.roles.add(role));
    await audit({ guildId: guild.id, actorId: member.id, action: has ? "Rol retirado" : "Rol asignado", resource: key });
    await i.editReply(ok(has ? `Te quité ${role}.` : `Ahora tienes ${role}.`));
  });

  route("roles:clear", "member", "reply", async ({ i, guild, member }) => {
    const roles = [await findRole(guild, "notify-tiktok"), await findRole(guild, "notify-general")].filter((r) => r !== null && member.roles.cache.has(r.id));
    if (roles.length) {
      await member.roles.remove(roles as NonNullable<(typeof roles)[number]>[]);
      await audit({ guildId: guild.id, actorId: member.id, action: "Rol retirado", resource: "notificaciones" });
    }
    await i.editReply(ok("No recibirás avisos."));
  });

  route("roles:mine", "member", "reply", async ({ i, guild, member }) => {
    const rows = await db.roleConfig.findMany({ where: { guildId: guild.id } });
    const mine = ROLES.filter((spec) => rows.some((r) => r.key === spec.key && member.roles.cache.has(r.roleId)));
    await i.editReply({ embeds: [embed("Tus roles", mine.map((r) => `• ${r.name}`).join("\n") || "Todavía no tienes roles de TikTok Growth.")] });
  });

  route("roles:booster", "member", "reply", async ({ i, guild, member }) => {
    const active = await db.booster.findUnique({ where: { guildId_activeKey: { guildId: guild.id, activeKey: member.id } } });
    await i.editReply({
      embeds: [embed("Rol Booster", active ? `Impulsas el servidor desde ${discordTime(active.startedAt, "d")}.` : "No estás impulsando el servidor. El rol se asigna automáticamente al hacerlo.")],
    });
  });
}
