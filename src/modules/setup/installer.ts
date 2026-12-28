import { ALL_CHANNELS, BOT_PERMISSIONS, CATEGORIES, EVERYONE_FORBIDDEN, ROLES, type Access, type Perm } from "../../config/blueprint.js";
import { db, mutex } from "../../database/client.js";
import { audit } from "../../services/audit.js";
import { getSettings } from "../../services/settings.js";
import type { GuildGateway, GwChannel, GwRole, Overwrite } from "./gateway.js";

const normalize = (name: string) =>
  name.split("・").pop()!.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\s_]+/g, "-");

export interface Plan {
  missingPermissions: { perm: Perm; reason: string; optional: boolean }[];
  createRoles: string[];
  adoptRoles: string[];
  createChannels: string[];
  adoptChannels: string[];
  everyoneRemove: Perm[];
}

export interface Report extends Plan {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

async function inspect(gateway: GuildGateway) {
  const guildId = gateway.guildId;
  const [roles, channels, roleRows, channelRows] = await Promise.all([
    gateway.roles(),
    gateway.channels(),
    db.roleConfig.findMany({ where: { guildId } }),
    db.channelConfig.findMany({ where: { guildId } }),
  ]);
  const usedRoles = new Set<string>();
  const foundRoles = new Map<string, { role: GwRole; createdByBot: boolean }>();
  for (const spec of ROLES) {
    const row = roleRows.find((r) => r.key === spec.key);
    const byId = row && roles.find((r) => r.id === row.roleId);
    const match = byId ?? roles.find((r) => !r.managed && !usedRoles.has(r.id) && normalize(r.name) === normalize(spec.name));
    if (match) {
      usedRoles.add(match.id);
      foundRoles.set(spec.key, { role: match, createdByBot: Boolean(byId && row?.createdByBot) });
    }
  }
  const usedChannels = new Set<string>();
  const foundChannels = new Map<string, { channel: GwChannel; createdByBot: boolean }>();
  const specs = [
    ...CATEGORIES.map((c) => ({ key: c.key, name: c.name, type: "category" as const })),
    ...ALL_CHANNELS.map((c) => ({ key: c.key, name: c.key, type: "text" as const })),
  ];
  for (const spec of specs) {
    const row = channelRows.find((r) => r.key === spec.key);
    const byId = row && channels.find((c) => c.id === row.channelId);
    const match = byId ?? channels.find((c) => c.type === spec.type && !usedChannels.has(c.id) && normalize(c.name) === normalize(spec.name));
    if (match) {
      usedChannels.add(match.id);
      foundChannels.set(spec.key, { channel: match, createdByBot: Boolean(byId && row?.createdByBot) });
    }
  }
  return { foundRoles, foundChannels };
}

export async function planInstall(gateway: GuildGateway): Promise<Plan> {
  const { foundRoles, foundChannels } = await inspect(gateway);
  const have = new Set(gateway.botPermissions());
  return {
    missingPermissions: have.has("Administrator")
      ? []
      : BOT_PERMISSIONS.filter((p) => !have.has(p.perm)).map((p) => ({ ...p, optional: Boolean(p.optional) })),
    createRoles: ROLES.filter((r) => !foundRoles.has(r.key)).map((r) => r.name),
    adoptRoles: ROLES.filter((r) => foundRoles.has(r.key)).map((r) => r.name),
    createChannels: ALL_CHANNELS.filter((c) => !foundChannels.has(c.key)).map((c) => c.key),
    adoptChannels: ALL_CHANNELS.filter((c) => foundChannels.has(c.key)).map((c) => c.key),
    everyoneRemove: gateway.everyonePermissions().filter((p) => EVERYONE_FORBIDDEN.includes(p)),
  };
}

export function buildOverwrites(
  access: Access,
  ids: { everyone: string; bot: string; roles: Record<string, string | undefined> },
  options: { verification: boolean; grantable: Set<Perm> },
): Overwrite[] {
  const list = new Map<string, Overwrite>();
  const add = (id: string | undefined, allow: Perm[], deny: Perm[] = [], type: "role" | "member" = "role") => {
    if (!id) return;
    const keep = (perms: Perm[]) => perms.filter((p) => options.grantable.has(p));
    list.set(id, { id, type, allow: keep(allow), deny: keep(deny) });
  };
  const read: Perm[] = ["ViewChannel", "ReadMessageHistory"];
  const write: Perm[] = ["SendMessages", "CreatePublicThreads", "CreatePrivateThreads", "SendMessagesInThreads"];
  const staffIds = [ids.roles.admin, ids.roles.moderator, ids.roles.staff];
  const audience = options.verification ? ids.roles.verified : ids.everyone;

  switch (access) {
    case "public":
      add(ids.everyone, read, write);
      break;
    case "verification":
      add(ids.everyone, read, write);
      break;
    case "readonly":
    case "chat": {
      if (options.verification) add(ids.everyone, [], ["ViewChannel", ...write]);
      add(audience, access === "chat" ? [...read, "SendMessages"] : read, access === "chat" ? [] : write);
      break;
    }
    case "booster":
      add(ids.everyone, [], ["ViewChannel", ...write]);
      add(ids.roles.booster, read, write);
      break;
    case "staff":
    case "logs":
      add(ids.everyone, [], ["ViewChannel", ...write]);
      break;
  }
  for (const id of staffIds) {
    if (access === "logs" && id !== ids.roles.admin) add(id, read, ["SendMessages"]);
    else add(id, [...read, "SendMessages"]);
  }
  add(ids.bot, ["ViewChannel", "ReadMessageHistory", "SendMessages", "EmbedLinks", "AttachFiles", "ManageMessages", "ManageChannels"], [], "member");
  return [...list.values()];
}

/**
 * Crea solo lo que falta. Nunca borra. Los permisos se aplican a los canales que
 * creó el bot; a los canales preexistentes solo si `applyToExisting` es verdadero.
 */
export async function install(
  gateway: GuildGateway,
  options: { actorId: string | null; applyToExisting?: boolean; fixEveryone?: boolean },
): Promise<Report> {
  const guildId = gateway.guildId;
  return mutex(`install:${guildId}`, () => runInstall(gateway, options)).catch(async (error) => {
    await audit({ guildId, actorId: options.actorId, action: "Instalación fallida", result: "ERROR", context: { error: String(error) } });
    throw error;
  });
}

async function runInstall(
  gateway: GuildGateway,
  options: { actorId: string | null; applyToExisting?: boolean; fixEveryone?: boolean },
): Promise<Report> {
  const guildId = gateway.guildId;
  const plan = await planInstall(gateway);
  const report: Report = { ...plan, ok: false, errors: [], warnings: [] };
  const required = plan.missingPermissions.filter((p) => !p.optional);
  if (required.length) {
    report.errors.push(`Faltan permisos obligatorios: ${required.map((p) => `${p.perm} (${p.reason})`).join(", ")}`);
    return report;
  }
  const settings = await getSettings(guildId);
  const botPerms = gateway.botPermissions();
  const grantable = new Set<Perm>(botPerms.includes("Administrator") ? [...BOT_PERMISSIONS.map((p) => p.perm), ...EVERYONE_FORBIDDEN, "AddReactions", "CreatePublicThreads", "CreatePrivateThreads", "SendMessagesInThreads"] : botPerms);
  // Negar o permitir hilos en un canal no amplía permisos globales del bot
  const channelGrantable = new Set<Perm>([...grantable, "CreatePublicThreads", "CreatePrivateThreads", "SendMessagesInThreads"].filter((p) => botPerms.includes("Administrator") || botPerms.includes(p as Perm)) as Perm[]);
  const attempt = async (what: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (error) {
      report.errors.push(`${what}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const { foundRoles, foundChannels } = await inspect(gateway);

  if (options.fixEveryone !== false && plan.everyoneRemove.length) {
    await attempt("Ajustar @everyone", () => gateway.removeEveryonePermissions(plan.everyoneRemove));
  }

  const roleIds: Record<string, string> = {};
  const newRoles: string[] = [];
  for (const spec of ROLES) {
    const found = foundRoles.get(spec.key);
    await attempt(`Rol ${spec.name}`, async () => {
      let id = found?.role.id;
      let createdByBot = found?.createdByBot ?? false;
      if (!id) {
        const permissions = spec.permissions.filter((p) => grantable.has(p));
        id = (await gateway.createRole({ name: spec.name, color: spec.color, hoist: spec.hoist, permissions })).id;
        createdByBot = true;
        newRoles.push(id);
      } else if (found!.role.position >= gateway.botHighestPosition()) {
        report.warnings.push(`El rol ${spec.name} está por encima del rol del bot: súbelo en Ajustes > Roles para que pueda asignarlo.`);
      }
      roleIds[spec.key] = id;
      await db.roleConfig.upsert({
        where: { guildId_key: { guildId, key: spec.key } },
        create: { guildId, key: spec.key, roleId: id, createdByBot },
        update: { roleId: id, createdByBot },
      });
    });
  }
  // Solo se reordenan los roles recién creados; los existentes conservan su posición
  if (newRoles.length === ROLES.length) {
    await attempt("Ordenar roles", () => gateway.orderRoles(ROLES.map((r) => roleIds[r.key]!)));
  }

  const ids = { everyone: guildId, bot: gateway.botUserId, roles: roleIds };
  const save = (key: string, channelId: string, createdByBot: boolean) =>
    db.channelConfig.upsert({
      where: { guildId_key: { guildId, key } },
      create: { guildId, key, channelId, createdByBot },
      update: { channelId, createdByBot },
    });

  // Solo se renombran los canales del bot o los que conservan el nombre sin decorar
  const decorate = async (found: { channel: GwChannel; createdByBot: boolean }, label: string, plain: string) => {
    const { id, name } = found.channel;
    if (name !== label && (found.createdByBot || name === plain)) await gateway.rename(id, label);
  };

  for (const category of CATEGORIES) {
    let parentId = foundChannels.get(category.key)?.channel.id;
    await attempt(`Categoría ${category.name}`, async () => {
      let createdByBot = foundChannels.get(category.key)?.createdByBot ?? false;
      if (!parentId) {
        parentId = (await gateway.createCategory(category.name)).id;
        createdByBot = true;
      } else {
        await decorate(foundChannels.get(category.key)!, category.name, category.name.split("・").pop()!);
      }
      await save(category.key, parentId, createdByBot);
    });
    if (!parentId) continue;
    for (const spec of category.channels) {
      await attempt(`Canal #${spec.key}`, async () => {
        const found = foundChannels.get(spec.key);
        const overwrites = buildOverwrites(spec.access, ids, { verification: settings.modules.verification, grantable: channelGrantable });
        if (!found) {
          const channel = await gateway.createText({ name: spec.label, parentId: parentId!, topic: spec.topic, overwrites });
          await save(spec.key, channel.id, true);
          return;
        }
        await save(spec.key, found.channel.id, found.createdByBot);
        await decorate(found, spec.label, spec.key);
        if (found.createdByBot || options.applyToExisting) await gateway.setOverwrites(found.channel.id, overwrites);
        else report.warnings.push(`#${spec.key} ya existía: conservé sus permisos.`);
      });
    }
  }

  // Comprobación final contra Discord
  const after = await planInstall(gateway);
  if (after.createRoles.length) report.errors.push(`Roles que siguen faltando: ${after.createRoles.join(", ")}`);
  if (after.createChannels.length) report.errors.push(`Canales que siguen faltando: ${after.createChannels.join(", ")}`);
  report.ok = report.errors.length === 0;

  await db.serverSettings.upsert({
    where: { guildId },
    create: { guildId, data: settings, installedAt: report.ok ? new Date() : null, lastSyncAt: new Date() },
    update: { lastSyncAt: new Date(), ...(report.ok ? { installedAt: new Date() } : {}) },
  });
  await audit({
    guildId,
    actorId: options.actorId,
    action: "Instalación ejecutada",
    result: report.ok ? "OK" : "ERROR",
    context: { rolesCreados: plan.createRoles.length, canalesCreados: plan.createChannels.length, errores: report.errors.length },
  });
  return report;
}
