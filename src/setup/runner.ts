/** Auto-setup idempotente: busca por ID guardado, luego por nombre exacto, y crea solo lo que falta. */
import { createHash } from "node:crypto";
import {
  ChannelType,
  PermissionFlagsBits as P,
  type BaseMessageOptions,
  type CategoryChannel,
  type Guild,
  type Role,
  type TextChannel,
} from "discord.js";
import { COLORS } from "../config/constants.js";
import type { Env } from "../config/env.js";
import { db } from "../db/client.js";
import { loadResources, saveResource } from "../db/resources.js";
import { postToChannel } from "../modules/logs/audit.js";
import { controlPanel, infoPanel, memberPanel, verifyPanel } from "../panels/panels.js";
import { logger } from "../utils/logger.js";
import { createQueue } from "../utils/queue.js";
import { ensureAutoMod } from "./automod.js";
import { CATEGORIES, ROLES, overwritesFor, type Overwrite, type RoleKey } from "./blueprint.js";

export interface SetupReport {
  created: string[];
  repaired: string[];
  unchanged: number;
  problems: string[];
}

const bits = (flags: bigint[]) => flags.reduce((all, f) => all | f, 0n);
const running = new Map<string, Promise<SetupReport>>();

/** Si ya hay un setup en marcha para el servidor, devuelve ese mismo. */
/** Con `quiet` (revisión periódica) solo se escribe en logs si algo cambió. */
export function runSetup(guild: Guild, env: Env, pauseMs = 350, quiet = false): Promise<SetupReport> {
  let current = running.get(guild.id);
  if (!current) {
    current = setup(guild, env, pauseMs, quiet).finally(() => running.delete(guild.id));
    running.set(guild.id, current);
  }
  return current;
}

async function setup(guild: Guild, env: Env, pauseMs: number, quiet: boolean): Promise<SetupReport> {
  const report: SetupReport = { created: [], repaired: [], unchanged: 0, problems: [] };
  const queue = createQueue(pauseMs);
  /** Un paso que falla se anota y el setup continúa. */
  const step = async <T>(label: string, task: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await queue(task);
    } catch (error) {
      report.problems.push(`${label}: ${(error as Error).message}`);
      logger.error({ module: "setup", event: "step_failed", guildId: guild.id, err: error }, label);
    }
  };

  await db.guildConfig.upsert({ where: { guildId: guild.id }, create: { guildId: guild.id }, update: {} });
  const saved = await loadResources(guild.id);
  await guild.roles.fetch();
  await guild.channels.fetch();
  const me = await guild.members.fetchMe();

  if (!me.permissions.has(P.Administrator)) report.problems.push("No tengo el permiso Administrador.");
  if (!guild.roles.cache.has(env.OWNER_ROLE_ID)) report.problems.push("No encuentro el rol Owner (OWNER_ROLE_ID).");

  // Roles
  const roleIds: Partial<Record<RoleKey, string>> = {};
  for (const spec of ROLES) {
    const key = `role:${spec.key}`;
    const known = saved.get(key)?.discordId;
    let role: Role | undefined = known ? guild.roles.cache.get(known) : undefined;
    role ??= guild.roles.cache.find((r) => r.name === spec.name && !r.managed && r.id !== env.OWNER_ROLE_ID);
    if (!role) {
      role = await step(`Rol ${spec.name}`, () =>
        guild.roles.create({
          name: spec.name,
          colors: { primaryColor: spec.color ?? 0 },
          hoist: spec.hoist ?? false,
          mentionable: false,
          permissions: spec.permissions,
        }),
      );
      if (role) report.created.push(`rol ${spec.name}`);
    } else if (role.comparePositionTo(me.roles.highest) >= 0) {
      report.problems.push(`El rol ${spec.name} está por encima del mío: súbeme en Ajustes → Roles.`);
    } else if (role.permissions.bitfield !== bits(spec.permissions) || role.mentionable) {
      const target = role;
      if (
        await step(`Permisos de ${spec.name}`, () => target.edit({ permissions: spec.permissions, mentionable: false }))
      )
        report.repaired.push(`rol ${spec.name}`);
    } else report.unchanged++;
    if (!role) continue;
    roleIds[spec.key] = role.id;
    if (known !== role.id) await saveResource(guild.id, key, role.id);
  }

  // Categorías y canales
  const channelIds: Record<string, string> = {};
  for (const category of CATEGORIES) {
    const everyone = guild.roles.everyone.id;
    const categoryKey = `category:${category.key}`;
    const knownCategory = saved.get(categoryKey)?.discordId;
    let parent = (knownCategory ? guild.channels.cache.get(knownCategory) : undefined) as CategoryChannel | undefined;
    parent ??= guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === category.name) as
      CategoryChannel | undefined;
    if (!parent) {
      parent = await step(`Categoría ${category.name}`, () =>
        guild.channels.create({
          name: category.name,
          type: ChannelType.GuildCategory,
          permissionOverwrites: category.staffOnly ? overwritesFor("staff", everyone, roleIds) : [],
        }),
      );
      if (parent) report.created.push(`categoría ${category.name}`);
    }
    if (parent && knownCategory !== parent.id) await saveResource(guild.id, categoryKey, parent.id);

    for (const spec of category.channels) {
      const key = `channel:${spec.key}`;
      const known = saved.get(key)?.discordId;
      const wanted = overwritesFor(spec.access, everyone, roleIds);
      let channel = (known ? guild.channels.cache.get(known) : undefined) as TextChannel | undefined;
      channel ??= guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name === spec.name) as
        TextChannel | undefined;
      if (!channel) {
        channel = await step(`Canal ${spec.name}`, () =>
          guild.channels.create({
            name: spec.name,
            type: ChannelType.GuildText,
            parent: parent?.id,
            rateLimitPerUser: spec.slowmode ?? 0,
            permissionOverwrites: wanted,
          }),
        );
        if (channel) report.created.push(`canal ${spec.name}`);
      } else {
        const target = channel;
        const wrong = wanted.filter((o) => !matches(target, o));
        for (const o of wrong) {
          await step(`Permisos de ${spec.name}`, () => target.permissionOverwrites.edit(o.id, toOptions(o)));
        }
        const slow = (spec.slowmode ?? 0) !== (target.rateLimitPerUser ?? 0) && spec.slowmode !== undefined;
        if (slow) await step(`Slowmode de ${spec.name}`, () => target.setRateLimitPerUser(spec.slowmode!));
        if (wrong.length || slow) report.repaired.push(`canal ${spec.name}`);
        else report.unchanged++;
      }
      if (!channel) continue;
      channelIds[spec.key] = channel.id;
      if (known !== channel.id) await saveResource(guild.id, key, channel.id);
    }
  }

  await stripMentionEveryone(guild, env, roleIds.admin, me.roles.highest, report, step);

  const automod = await step("AutoMod", () =>
    ensureAutoMod(
      guild,
      channelIds.seguridad,
      [roleIds.admin, roleIds.mod].filter((id): id is string => Boolean(id)),
    ),
  );
  if (automod) {
    report.created.push(...automod.created.map((n) => `regla ${n}`));
    report.problems.push(...automod.failed);
  }

  // Canales ajenos que un usuario sin verificar puede ver: se avisa, no se tocan.
  const ours = new Set([channelIds.verificar, channelIds.info]);
  const open = guild.channels.cache.filter(
    (c) =>
      c.type === ChannelType.GuildText &&
      !ours.has(c.id) &&
      !Object.values(channelIds).includes(c.id) &&
      c.permissionsFor(guild.roles.everyone).has(P.ViewChannel),
  );
  if (open.size)
    report.problems.push(
      `Sin verificar también se ven estos canales que no creé: ${open.map((c) => `<#${c.id}>`).join(" ")}`,
    );

  await db.guildConfig.update({ where: { guildId: guild.id }, data: { setupAt: new Date() } });

  // Paneles: se editan si cambiaron y nunca se repiten.
  const panels: [string, string, BaseMessageOptions][] = [
    ["verify", "verificar", verifyPanel()],
    ["info", "info", infoPanel()],
    ["member", "panel", memberPanel()],
    ["control", "control", await controlPanel(guild)],
  ];
  for (const [name, channelKey, payload] of panels) {
    const channelId = channelIds[channelKey];
    if (!channelId) continue;
    await step(`Panel ${name}`, async () => {
      const result = await publishPanel(guild, channelId, `panel:${name}`, payload);
      if (result === "created") report.created.push(`panel ${name}`);
      else if (result === "repaired" && name !== "control") report.repaired.push(`panel ${name}`);
      else report.unchanged++;
    });
  }

  if (!quiet || report.created.length || report.repaired.length) await announce(guild, report);
  return report;
}

function matches(channel: TextChannel, wanted: Overwrite) {
  const current = channel.permissionOverwrites.cache.get(wanted.id);
  if (!current) return false;
  return wanted.allow.every((f) => current.allow.has(f)) && wanted.deny.every((f) => current.deny.has(f));
}

function toOptions(o: Overwrite) {
  const names = new Map(Object.entries(P).map(([name, value]) => [value, name]));
  return Object.fromEntries([...o.allow.map((f) => [names.get(f), true]), ...o.deny.map((f) => [names.get(f), false])]);
}

/** Solo el rol Owner y el rol Admin conservan Mention Everyone, en roles y en canales. */
async function stripMentionEveryone(
  guild: Guild,
  env: Env,
  adminRoleId: string | undefined,
  botRole: Role,
  report: SetupReport,
  step: <T>(label: string, task: () => Promise<T>) => Promise<T | undefined>,
) {
  const keep = new Set([env.OWNER_ROLE_ID, adminRoleId, botRole.id]);
  for (const role of guild.roles.cache.values()) {
    if (keep.has(role.id) || !role.permissions.has(P.MentionEveryone, false)) continue;
    if (role.id !== guild.roles.everyone.id && role.comparePositionTo(botRole) >= 0) {
      report.problems.push(`No puedo quitar @everyone al rol ${role.name}: está por encima del mío.`);
      continue;
    }
    if (
      await step(`Quitar @everyone a ${role.name}`, () =>
        role.setPermissions(role.permissions.remove(P.MentionEveryone)),
      )
    ) {
      report.repaired.push(`@everyone retirado a ${role.name}`);
    }
  }
  for (const channel of guild.channels.cache.values()) {
    if (!("permissionOverwrites" in channel)) continue;
    for (const overwrite of channel.permissionOverwrites.cache.values()) {
      if (keep.has(overwrite.id) || !overwrite.allow.has(P.MentionEveryone)) continue;
      if (
        await step(`Quitar @everyone en ${channel.name}`, () =>
          channel.permissionOverwrites.edit(overwrite.id, { MentionEveryone: false }),
        )
      ) {
        report.repaired.push(`@everyone retirado en ${channel.name}`);
      }
    }
  }
}

export async function publishPanel(guild: Guild, channelId: string, key: string, payload: BaseMessageOptions) {
  const channel = (await guild.channels.fetch(channelId)) as TextChannel;
  const hash = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  const saved = (await loadResources(guild.id)).get(key);
  const message = saved ? await channel.messages.fetch(saved.discordId).catch(() => null) : null;
  if (message) {
    if (saved!.hash === hash) return "unchanged" as const;
    await message.edit(payload);
    await saveResource(guild.id, key, message.id, hash);
    return "repaired" as const;
  }
  const sent = await channel.send({ ...payload, allowedMentions: { parse: [] } });
  await saveResource(guild.id, key, sent.id, hash);
  return "created" as const;
}

async function announce(guild: Guild, report: SetupReport) {
  const lines = [
    `Creados: ${report.created.length} · Reparados: ${report.repaired.length} · Sin cambios: ${report.unchanged}`,
    ...report.created.map((c) => `➕ ${c}`),
    ...report.repaired.map((c) => `🔧 ${c}`),
    ...report.problems.map((p) => `⚠️ ${p}`),
    "**Setup completado**",
  ];
  logger.info(
    {
      module: "setup",
      event: "done",
      guildId: guild.id,
      created: report.created.length,
      repaired: report.repaired.length,
      problems: report.problems,
    },
    "Setup completado",
  );
  await postToChannel(
    guild,
    "channel:logs",
    "Auto-setup",
    lines.join("\n"),
    report.problems.length ? COLORS.warn : COLORS.ok,
  );
  if (report.problems.some((p) => /Administrador|por encima/.test(p))) {
    const owner = await guild.fetchOwner().catch(() => null);
    await owner
      ?.send(`Revisa mis permisos en **${guild.name}**:\n${report.problems.join("\n").slice(0, 1800)}`)
      .catch(() => undefined);
  }
}
