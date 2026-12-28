import { describe, expect, it } from "vitest";
import { db } from "../src/database/client.js";
import { install, planInstall } from "../src/modules/setup/installer.js";
import { FakeGuild, newId } from "./fake.js";

describe("instalación", () => {
  it("crea 7 categorías, 27 canales y 9 roles y limpia @everyone", async () => {
    const guild = new FakeGuild();
    const report = await install(guild, { actorId: null });
    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
    expect(guild.created).toEqual({ roles: 9, channels: 34 });
    expect(guild.everyone).toEqual(["ViewChannel", "SendMessages"]);
    expect(guild.roleList.map((r) => r.name)).not.toContain("@everyone");
  });

  it("repetida (incluso a la vez) no duplica nada", async () => {
    const guild = new FakeGuild();
    await Promise.all([install(guild, { actorId: null }), install(guild, { actorId: null })]);
    await install(guild, { actorId: null });
    expect(guild.created).toEqual({ roles: 9, channels: 34 });
  });

  it("sin permisos no crea nada y dice cuáles faltan", async () => {
    const guild = new FakeGuild();
    guild.perms = ["ViewChannel", "SendMessages"];
    const report = await install(guild, { actorId: null });
    expect(report.ok).toBe(false);
    expect(report.errors[0]).toContain("ManageChannels");
    expect(report.errors[0]).toContain("ManageRoles");
    expect(guild.created).toEqual({ roles: 0, channels: 0 });
  });

  it("reutiliza recursos existentes sin tocar sus permisos salvo confirmación", async () => {
    const guild = new FakeGuild();
    const mine = { id: newId(), name: "reglas", type: "text" as const, parentId: null };
    guild.channelList.push(mine);
    guild.roleList.push({ id: newId(), name: "staff", position: 2, managed: false });
    const report = await install(guild, { actorId: null });
    expect(report.createChannels).not.toContain("reglas");
    expect(report.createRoles).not.toContain("Staff");
    expect(guild.overwrites.has(mine.id)).toBe(false);
    expect(mine.name).toBe("「📜」規則・reglas");
    await install(guild, { actorId: null, applyToExisting: true });
    expect(guild.overwrites.has(mine.id)).toBe(true);
  });

  it("recrea solo un canal borrado", async () => {
    const guild = new FakeGuild();
    await install(guild, { actorId: null });
    guild.channelList = guild.channelList.filter((c) => !c.name.endsWith("・logs"));
    expect((await planInstall(guild)).createChannels).toEqual(["logs"]);
    await install(guild, { actorId: null });
    expect(guild.created.channels).toBe(35);
  });

  it("los canales de staff quedan ocultos a @everyone y los informativos sin escritura", async () => {
    const guild = new FakeGuild();
    await install(guild, { actorId: null });
    const everyone = async (key: string) => {
      const row = await db.channelConfig.findUniqueOrThrow({ where: { guildId_key: { guildId: guild.guildId, key } } });
      return guild.overwrites.get(row.channelId)!.find((o) => o.id === guild.guildId)!;
    };
    expect((await everyone("logs-staff")).deny).toContain("ViewChannel");
    expect((await everyone("reglas")).deny).toContain("SendMessages");
    expect((await everyone("subir-tiktok")).deny).toContain("ViewChannel");
  });
});
