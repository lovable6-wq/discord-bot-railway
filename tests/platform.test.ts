import { hasLevel, setConfigRole } from "../src/bot/context.js";
import { MEMES, welcomeCard } from "../src/modules/welcome/card.js";
import { describe, expect, it } from "vitest";
import { loadEnv } from "../src/config/env.js";
import { db, databaseOk } from "../src/database/client.js";
import { createBackup, restoreBackup } from "../src/modules/maintenance/backup.js";
import { every, runDueJobs } from "../src/modules/maintenance/scheduler.js";
import { Detector } from "../src/modules/security/detector.js";
import { decayLevels, escalate, getLevel, setLevel } from "../src/modules/security/service.js";
import { settingsSchema } from "../src/services/settings.js";
import { newId } from "./fake.js";

const config = settingsSchema.parse({}).security;

describe("anti-raid", () => {
  it("detecta repetición, menciones, enlaces e invitaciones y respeta mensajes normales", () => {
    const d = new Detector();
    const see = (content: string, mentions = 0, userId = newId()) => d.inspect({ guildId: "g", userId, content, mentions, now: 1000 }, config);
    expect(see("hola a todos")).toBeNull();
    expect(see("mira https://www.tiktok.com/@a/video/7400000000000000001")).toBeNull();
    expect(see("x", 10)?.type).toBe("mentions");
    expect(see("free nitro aquí")?.type).toBe("link");
    expect(see("discord.gg/abc")?.type).toBe("invite");
    const user = newId();
    const results = [1, 2, 3, 4].map(() => see("compra ya", 0, user));
    expect(results.at(-1)?.type).toBe("repeat");
    const bursts = Array.from({ length: 10 }, (_, i) => d.burst("join:g", 8, 30_000, i));
    expect(bursts.filter(Boolean)).toHaveLength(1);
  });

  it("sube como máximo a Alerta y vuelve a Normal; Emergencia es manual", async () => {
    const guild = newId();
    expect(await escalate(guild, "ALERT", "x")).toBe(true);
    expect(await escalate(guild, "CAUTION", "x")).toBe(false);
    await decayLevels(new Date(Date.now() + 3600_000));
    expect(await getLevel(guild)).toBe("NORMAL");
    await setLevel(guild, "EMERGENCY", "admin", "x");
    await decayLevels(new Date(Date.now() + 3600_000));
    expect(await getLevel(guild)).toBe("EMERGENCY");
  });
});

describe("reinicios y recuperación", () => {
  it("las tareas persisten, se ejecutan una vez y reintentan", async () => {
    let runs = 0;
    const job = { name: `j${newId()}`, next: every(60), run: async () => void runs++ };
    const now = new Date();
    await Promise.all([runDueJobs([job], now), runDueJobs([job], now)]);
    expect(runs).toBe(1);
    await runDueJobs([job], new Date(now.getTime() + 30_000));
    expect(runs).toBe(1);
    await runDueJobs([job], new Date(now.getTime() + 61_000));
    expect(runs).toBe(2);
    const failing = { name: `f${newId()}`, next: every(60), run: async () => { throw new Error("boom"); } };
    await runDueJobs([failing], now);
    expect((await db.scheduledJob.findUniqueOrThrow({ where: { name: failing.name } })).lastError).toContain("boom");
  });

  it("Prisma vuelve a conectar tras desconectarse", async () => {
    await db.$disconnect();
    expect(await databaseOk()).toBe(true);
  });

  it("respalda y restaura sin duplicar y con secuencias correctas", async () => {
    const guildId = newId();
    await db.auditLog.create({ data: { guildId, action: "respaldo" } });
    const file = await createBackup();
    await db.auditLog.deleteMany({ where: { guildId } });
    await restoreBackup(file);
    await restoreBackup(file);
    expect(await db.auditLog.count({ where: { guildId } })).toBe(1);
    await db.auditLog.create({ data: { guildId, action: "después" } });
  });

  it("exige las variables obligatorias", () => {
    expect(() => loadEnv({})).toThrow("DISCORD_TOKEN, DATABASE_URL");
  });
});

describe("rol de configuración y bienvenida", () => {
  it("con CONFIG_ROLE_ID solo ese rol y el propietario configuran", async () => {
    const member = (roles: string[], admin = false) =>
      ({ id: "1", guild: { id: "g-config", ownerId: "2" }, permissions: { has: () => admin }, roles: { cache: { has: (id: string) => roles.includes(id) } } }) as never;
    setConfigRole("owner-role");
    try {
      expect(await hasLevel(member(["owner-role"]), "admin")).toBe(true);
      expect(await hasLevel(member([], true), "admin")).toBe(false);
    } finally {
      setConfigRole(undefined);
    }
    expect(await hasLevel(member([], true), "admin")).toBe(true);
  });

  it("dibuja la tarjeta de bienvenida y trae memes", async () => {
    const png = await welcomeCard({ name: "Ana 小", avatarUrl: null, memberCount: 3 });
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(MEMES.length).toBeGreaterThanOrEqual(6);
  });
});
