import { ChannelType, PermissionFlagsBits as P, type Guild } from "discord.js";
import { afterAll, expect, it } from "vitest";
import { loadEnv } from "../src/config/env.js";
import { db } from "../src/db/client.js";
import { runSetup } from "../src/setup/runner.js";
import { fakeGuild } from "./fake.js";

const env = loadEnv({ DISCORD_TOKEN: "x", DATABASE_URL: process.env.DATABASE_URL });
afterAll(() => db.$disconnect());

it("instala una vez y al repetir no duplica nada", async () => {
  const fake = fakeGuild();
  const guild = fake as unknown as Guild;
  const first = await runSetup(guild, env, 0);
  const texts = () => fake.channels.cache.filter((c) => c.type === ChannelType.GuildText);
  expect(texts().size).toBe(13);
  expect(first.created).toContain("panel verify");
  expect(fake.rules).toHaveLength(3);
  expect(fake.roles.everyone.permissions.has(P.MentionEveryone)).toBe(false);

  const roles = fake.roles.cache.size;
  const second = await runSetup(guild, env, 0);
  expect(second.created).toEqual([]);
  expect(second.repaired).toEqual([]);
  expect(fake.roles.cache.size).toBe(roles);
  expect(texts().size).toBe(13);
  const verify = texts().find((c) => c.name.includes("ᴠᴇʀɪꜰɪᴄᴀʀ"))!;
  expect(verify.sent.size).toBe(1);
});

it("recrea solo el canal borrado", async () => {
  const fake = fakeGuild();
  const guild = fake as unknown as Guild;
  await runSetup(guild, env, 0);
  fake.channels.cache.delete(fake.channels.cache.find((c) => c.name.includes("ᴄʜᴀᴛ"))!.id);
  const report = await runSetup(guild, env, 0);
  expect(report.created).toEqual(["canal 💬・ᴄʜᴀᴛ"]);
});
