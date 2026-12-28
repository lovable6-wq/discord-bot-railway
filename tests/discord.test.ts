/** Ejecuta todos los paneles, comandos y rutas con un servidor de Discord simulado en memoria. */
import { ChannelType, Collection, PermissionsBitField, type ChatInputCommandInteraction, type Guild, type GuildMember } from "discord.js";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { registerAllRoutes } from "../src/bot/routes.js";
import { dispatch, routes, type AnyComponent } from "../src/bot/router.js";
import { COMMANDS, runCommand } from "../src/commands/index.js";
import { db } from "../src/database/client.js";
import { PANELS, publishAllPanels } from "../src/modules/panels/publisher.js";
import { install } from "../src/modules/setup/installer.js";
import { discordGateway } from "../src/modules/setup/discordGateway.js";
import { newId } from "./fake.js";

const everyPermission = () => new PermissionsBitField(PermissionsBitField.All);
/** Valida los payloads como lo haría discord.js al enviarlos. */
const serialize = (payload: any) => {
  if (typeof payload === "string" || !payload) return payload;
  return {
    ...payload,
    embeds: payload.embeds?.map((e: any) => e.toJSON?.() ?? e),
    components: payload.components?.map((c: any) => c.toJSON?.() ?? c),
  };
};
const ids = (payload: any): string[] => JSON.stringify(serialize(payload) ?? {}).match(/"custom_id":"[^"]+"/g)?.map((m) => m.slice(13, -1)) ?? [];
const seen = new Set<string>();

function fakeMessage(channel: any, payload: any, author: string) {
  ids(payload).forEach((id) => seen.add(id));
  const message: any = {
    id: newId(), channelId: channel.id, author: { id: author }, url: `https://discord.com/channels/x/${channel.id}`,
    embeds: serialize(payload).embeds?.map((e: any) => ({ footer: e.footer })) ?? [],
    edit: async (next: any) => (ids(next).forEach((id) => seen.add(id)), message),
    delete: async () => {},
  };
  return message;
}

function fakeChannel(bot: string, data: { id?: string; name: string; type?: ChannelType; parentId?: string | null }) {
  const sent = new Collection<string, any>();
  const overwrites = new Map<string, unknown>();
  const channel: any = {
    id: data.id ?? newId(), name: data.name, type: data.type ?? ChannelType.GuildText, parentId: data.parentId ?? null,
    isTextBased: () => true, isThread: () => false,
    toString: () => `<#${channel.id}>`,
    permissionsFor: () => everyPermission(),
    permissionOverwrites: { cache: overwrites, edit: async (id: any, p: unknown) => void overwrites.set(id.id ?? id, p), delete: async (id: string) => void overwrites.delete(id) },
    send: async (payload: any) => {
      const message = fakeMessage(channel, payload, bot);
      sent.set(message.id, message);
      return message;
    },
    messages: { fetch: async (q: any) => (typeof q === "string" ? sent.get(q) ?? Promise.reject(new Error("unknown message")) : sent), delete: async () => {} },
    sent,
  };
  return channel;
}

function fakeGuild() {
  const botId = newId();
  const guildId = newId();
  const channels = new Collection<string, any>();
  const roles = new Collection<string, any>();
  const members = new Collection<string, any>();
  const makeRole = (id: string, name: string) => {
    const role: any = { id, name, position: 1, managed: false, permissions: new PermissionsBitField(), toString: () => `<@&${id}>`, edit: async () => role };
    roles.set(id, role);
    return role;
  };
  const everyone = makeRole(guildId, "@everyone");
  everyone.setPermissions = async (p: PermissionsBitField) => void (everyone.permissions = p);
  const client = { isReady: () => true, user: { id: botId } };
  const guild: any = {
    id: guildId, name: "Pruebas", ownerId: newId(), memberCount: 3, client,
    channels: {
      cache: channels,
      fetch: async (id?: string) => (id ? channels.get(id) ?? null : channels),
      create: async (input: any) => {
        const channel = fakeChannel(botId, { name: input.name, type: input.type, parentId: input.parent });
        channels.set(channel.id, channel);
        return channel;
      },
    },
    roles: {
      everyone, cache: roles,
      fetch: async (id?: string) => (id ? roles.get(id) ?? null : roles),
      create: async (input: any) => makeRole(newId(), input.name),
      setPositions: async () => {},
    },
    members: { fetch: async (id?: string) => (id ? members.get(id) ?? Promise.reject(new Error("unknown member")) : members), cache: members },
    autoModerationRules: { fetch: async () => new Collection(), create: async () => ({}) },
  };
  const addMember = (id: string, admin = false, premiumSince: Date | null = null) => {
    const cache = new Collection<string, any>();
    const member: any = {
      id, guild, premiumSince, joinedTimestamp: 0, moderatable: true,
      user: { id, tag: `u${id.slice(-4)}`, bot: false }, toString: () => `<@${id}>`,
      permissions: admin ? everyPermission() : new PermissionsBitField(),
      roles: {
        cache, highest: { position: 50 },
        add: async (r: any) => [r].flat().forEach((x) => cache.set(x.id, x)),
        remove: async (r: any) => [r].flat().forEach((x) => cache.delete(x.id)),
      },
      send: async (p: any) => (serialize(p), ids(p).forEach((x) => seen.add(x)), {}),
      timeout: async () => {},
    };
    members.set(id, member);
    return member as GuildMember;
  };
  guild.members.me = addMember(botId, true);
  return { guild: guild as Guild, addMember, channels };
}

interface Result {
  replies: any[];
  modal?: any;
  errors: string[];
}

async function press(guild: Guild, member: GuildMember, customId: string, opts: { values?: string[]; fields?: Record<string, string>; modal?: boolean } = {}): Promise<Result> {
  const result: Result = { replies: [], errors: [] };
  const record = async (payload: any) => {
    const data = serialize(payload);
    ids(payload).forEach((id) => seen.add(id));
    result.replies.push(data);
    const title: string = data?.embeds?.[0]?.title ?? "";
    if (title.startsWith("❌")) result.errors.push(data.embeds[0].description);
  };
  const i: any = {
    customId, deferred: false, replied: false,
    message: { flags: { has: () => true } },
    deferReply: async () => void (i.deferred = true),
    deferUpdate: async () => void (i.deferred = true),
    editReply: record, followUp: record, reply: record,
    showModal: async (m: any) => void (result.modal = m.toJSON()),
    isModalSubmit: () => Boolean(opts.modal),
    isFromMessage: () => true,
    fields: { getTextInputValue: (id: string) => opts.fields?.[id] ?? "" },
    ...(opts.values ? { values: opts.values } : {}),
  };
  await dispatch(i as AnyComponent, guild, member);
  return result;
}

const link = (n: number) => `https://www.tiktok.com/@ana/video/75000000000000000${n}`;

describe("interacciones de Discord (simuladas)", () => {
  const world = fakeGuild();
  const { guild } = world;
  let admin: GuildMember;
  let user: GuildMember;

  const ok = async (member: GuildMember, id: string, opts: Parameters<typeof press>[3] = {}) => {
    const result = await press(guild, member, id, opts);
    expect(result.errors, id).toEqual([]);
    expect(result.replies.length + (result.modal ? 1 : 0), id).toBeGreaterThan(0);
    return result;
  };
  const submit = (member: GuildMember, id: string, fields: Record<string, string>) => ok(member, id, { fields, modal: true });

  beforeAll(async () => {
    registerAllRoutes();
    admin = world.addMember(newId(), true);
    user = world.addMember(newId(), false, new Date());
    await install(discordGateway(guild), { actorId: admin.id });
    await publishAllPanels(guild);
  });

  it("publica cada panel una sola vez", async () => {
    const again = await publishAllPanels(guild);
    expect(again).toEqual({ created: 0, updated: Object.keys(PANELS).length, errors: [] });
    await db.panelMessage.deleteMany({ where: { guildId: guild.id } });
    expect((await publishAllPanels(guild)).created).toBe(0);
  });

  it("comandos", async () => {
    for (const command of COMMANDS) {
      const replies: any[] = [];
      const i: any = { commandName: command.data.name, deferred: false, replied: false, deferReply: async () => void (i.deferred = true), editReply: async (p: any) => void replies.push(serialize(p)), followUp: async (p: any) => void replies.push(serialize(p)), reply: async () => {} };
      await runCommand(i as ChatInputCommandInteraction, guild, admin);
      expect(replies.length, command.data.name).toBeGreaterThan(0);
      expect(JSON.stringify(replies), command.data.name).not.toContain("❌ No se pudo");
      ids(replies[0]).forEach((id) => seen.add(id));
    }
  });

  it("niega la administración a un miembro normal", async () => {
    for (const id of ["ctl:open", "setup:run:keep", "rew:approve:1", "sec:level:EMERGENCY", "int:select:dyno", "promo:approve:1"]) {
      expect((await press(guild, user, id)).errors[0], id).toContain("solo para");
    }
    expect((await press(guild, user, "roles:toggle:admin")).errors[0]).toContain("no es autoasignable");
  });

  it("miembro: verificación, roles, tutoriales, promociones, booster, tickets y puntos", async () => {
    for (const id of ["roles:verify", "roles:toggle:promoter", "roles:toggle:notify-tiktok", "roles:mine", "roles:booster", "roles:clear", "tut:show:faq", "tut:roles", "promo:submit", "promo:mine", "promo:profile", "promo:featured", "rew:contribute", "rew:ranking", "rew:profile", "rew:history", "rew:prizes"]) await ok(user, id);
    await submit(user, "promo:saveprofile", { url: "https://www.tiktok.com/@ana" });
    await submit(user, "promo:send", { url: link(1) });
    expect((await press(guild, user, "promo:send", { fields: { url: "https://x.com" }, modal: true })).errors[0]).toContain("no es un vídeo");
    const published = await db.promotion.findFirstOrThrow({ where: { guildId: guild.id, status: "PUBLISHED" } });

    await submit(admin, `promo:doReport:${published.id}`, { reason: "spam" });
    const event = await db.securityEvent.findFirstOrThrow({ where: { guildId: guild.id, type: "report" } });
    await ok(admin, `promo:report:${published.id}`);
    await ok(admin, `sec:valid:${event.id}`);

    const { syncBooster } = await import("../src/modules/boosters/handlers.js");
    await syncBooster(user);
    await ok(user, "boost:panel");
    await ok(user, "boost:request");
    await submit(user, "boost:send", { url: link(2) });
    const boost = await db.promotion.findFirstOrThrow({ where: { guildId: guild.id, type: "BOOSTER" } });
    await ok(admin, "ctl:review", { values: [String(boost.id)] });
    await ok(admin, `promo:approve:${boost.id}`);

    await submit(user, "promo:askfeatured", { url: link(3) });
    const featured = await db.promotion.findFirstOrThrow({ where: { guildId: guild.id, type: "FEATURED" } });
    await ok(admin, `promo:reject:${featured.id}`);
    await ok(admin, "promo:propose:ADMIN");
    await submit(admin, "promo:doPropose:ADMIN", { user: user.id, url: link(4) });
    const proposed = await db.promotion.findFirstOrThrow({ where: { guildId: guild.id, type: "ADMIN" } });
    await ok(user, `promo:consent:${proposed.id}:yes`);

    await ok(user, "tkt:open:general");
    const ticket = await db.ticket.findFirstOrThrow({ where: { guildId: guild.id } });
    expect((await press(guild, user, "tkt:open:general")).errors[0]).toContain("Ya tienes un ticket");
    for (const id of [`tkt:claim:${ticket.id}`, `tkt:add:${ticket.id}`, `tkt:remove:${ticket.id}`, `tkt:transcript:${ticket.id}`, `tkt:close:${ticket.id}`]) await ok(admin, id);
    const other = world.addMember(newId());
    await ok(admin, `tkt:doadd:${ticket.id}`, { values: [other.id] });
    await ok(admin, `tkt:doremove:${ticket.id}`, { values: [other.id] });
    await submit(user, `tkt:doclose:${ticket.id}`, { reason: "resuelto" });
    await ok(admin, `tkt:reopen:${ticket.id}`);

    await ok(user, "rew:kind", { values: ["feedback"] });
    await submit(user, "rew:submit:feedback", { note: "comenté" });
    await submit(user, "rew:submit:evidence", { note: "evento" });
    await ok(admin, "rew:validate:0");
    const pending = await db.pointsHistory.findMany({ where: { guildId: guild.id, status: "PENDING" } });
    await ok(admin, `rew:approve:${pending[0]!.id}`);
    await ok(admin, `rew:deny:${pending[1]!.id}`);
    await ok(admin, "rew:reverse");
    await submit(admin, "rew:doreverse", { id: String(pending[0]!.id), note: "error" });
    await ok(admin, "rew:close");
    await db.pointsHistory.create({ data: { guildId: guild.id, userId: user.id, kind: "review", amount: 3, weekKey: "2000-01-03" } });
    const { closeWeek } = await import("../src/modules/rewards/service.js");
    await closeWeek(guild.id, "2000-01-03");
    await ok(admin, "rew:doclose");
    await ok(user, "rew:claim");
    await submit(user, "rew:redeem", { url: link(5) });
  });

  it("anuncios", async () => {
    await ok(admin, "ann:new:info");
    await submit(admin, "ann:draft:info", { title: "Hola", body: "Mundo" });
    const draft = await db.announcementHistory.findFirstOrThrow({ where: { guildId: guild.id } });
    await ok(admin, "ann:history");
    await ok(admin, "ann:open", { values: [String(draft.id)] });
    await ok(admin, `ann:mention:${draft.id}`, { values: ["EVERYONE"] });
    await ok(admin, `ann:publish:${draft.id}`);
    await submit(admin, "ann:draft:event", { title: "Otro", body: "Más" });
    const second = await db.announcementHistory.findFirstOrThrow({ where: { guildId: guild.id, status: "DRAFT" } });
    await ok(admin, `ann:cancel:${second.id}`);
  });

  it("Growth Control: todas las secciones y ajustes", async () => {
    await ok(admin, "ctl:open");
    for (const page of ["cfg", "ch", "roles", "promo", "boost", "ann", "rew", "tkt", "sec", "int", "logs", "diag", "tut"]) await ok(admin, `ctl:page:${page}`);
    for (const id of ["ctl:logs:1", "ctl:promopage:0", "ctl:perms", "ctl:limits", "ctl:mentions", "ctl:notify", "ctl:tz", "ctl:rewardcfg", "ctl:seccfg", "ctl:togglepromo", "ctl:togglepromo", "ctl:onepercat", "ctl:grant", "ctl:repair", "ctl:panels", "ctl:heal", "ctl:removepromo", "ctl:boostcfg", "ctl:boostsync", "sec:exempt", "sec:events", "sec:automod", "setup:plan", "setup:run:keep", "setup:run:apply", "setup:cancel"]) await ok(admin, id);
    await ok(admin, "ctl:modules", { values: ["promotions", "boosters", "announcements", "tickets", "rewards", "security", "welcome", "verification"] });
    await submit(admin, "ctl:savelimits", { cooldown: "60", limit: "5", window: "6", days: "3" });
    await submit(admin, "ctl:savementions", { max: "1", gap: "24", channels: "anuncios" });
    await ok(admin, "ctl:approvers", { values: ["none"] });
    await submit(admin, "ctl:savenotify", { publish: "si", boost: "no", ticket: "si" });
    await submit(admin, "ctl:savetz", { tz: "America/Mexico_City" });
    await submit(admin, "ctl:saverewards", { points: "5,5,5,3,2", consistency: "10,3", hours: "48", reassign: "si" });
    await submit(admin, "ctl:savesec", { raid: "8,30", spam: "8,4", other: "6,4", delete: "si", invites: "si" });
    await submit(admin, "sec:saveexempt", { ids: user.id });
    await ok(admin, "ctl:pickch", { values: ["logs"] });
    await ok(admin, "ctl:pickch:2", { values: ["logs"] });
    const logs = await db.channelConfig.findUniqueOrThrow({ where: { guildId_key: { guildId: guild.id, key: "logs" } } });
    await ok(admin, "ctl:setch:logs", { values: [logs.channelId] });
    await ok(admin, "ctl:pickrole", { values: ["staff"] });
    const staff = await db.roleConfig.findUniqueOrThrow({ where: { guildId_key: { guildId: guild.id, key: "staff" } } });
    await ok(admin, "ctl:setrole:staff", { values: [staff.roleId] });
    await submit(admin, "ctl:dogrant", { user: user.id, role: "staff" });
    await submit(admin, "ctl:doremovepromo", { id: "1" });
    const any = await db.promotion.findFirstOrThrow({ where: { guildId: guild.id, status: "ACTIVE" } });
    await ok(admin, `promo:remove:${any.id}`);
    await ok(admin, "ctl:benefit", { values: ["color"] });
    await submit(admin, "ctl:saveboost", { slots: "3", days: "7", color: "ff00ff" });
    await ok(admin, "ctl:tutorial", { values: ["faq"] });
    await submit(admin, "ctl:savetutorial:faq", { title: "FAQ", body: "Ver <#reglas>" });
    await ok(admin, "int:show", { values: ["dyno"] });
    await ok(admin, "int:show", { values: ["automod"] });
    await ok(admin, "int:select:mee6");
    await ok(admin, "sec:level:EMERGENCY");
    await ok(admin, "sec:level:NORMAL");
    await ok(admin, `sec:timeout:${user.id}`);
    const other = world.addMember(newId());
    await ok(admin, `sec:dotimeout:${other.id}`);
    expect((await press(guild, admin, "ctl:savelimits", { fields: { cooldown: "-1", limit: "5", window: "6", days: "3" }, modal: true })).errors[0]).toContain("fuera de rango");
  });

  it("ningún botón, menú o formulario queda sin lógica", () => {
    for (const id of seen) expect(routes.has(id.split(":").slice(0, 2).join(":")) || id.startsWith("dm:consent:"), id).toBe(true);
    // Identificadores escritos en el código, también los de mensajes que no salen en estas pruebas
    const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"));
    const used = files.flatMap((f) => [...readFileSync(`src/${f}`, "utf8").matchAll(/(?:button|select|modal|setCustomId)\(\s*[`"]([a-z]+:[a-zA-Z]+)(?=[:"`])/g)].map((m) => m[1]!));
    expect(used.length).toBeGreaterThan(80);
    for (const id of used) expect(routes.has(id) || id === "dm:consent", id).toBe(true);
  });
});
