import { PermissionFlagsBits as P } from "discord.js";
import { describe, expect, it } from "vitest";
import { loadEnv } from "../src/config/env.js";
import { afterFailure, reviewReason, shuffled } from "../src/modules/verify/rules.js";
import { CATEGORIES, ROLES, overwritesFor } from "../src/setup/blueprint.js";
import { Level, canActOn, canMentionEveryone, levelOf } from "../src/utils/permissions.js";

const ids = { guildOwnerId: "1", ownerIds: ["2"], ownerRoleId: "owner", adminRoleId: "admin", modRoleId: "mod" };
const of = (id: string, ...roleIds: string[]) => levelOf({ id, roleIds }, ids);

describe("permisos", () => {
  it("solo dueño, Owner y Admin pueden @everyone", () => {
    expect([of("1"), of("2"), of("9", "owner"), of("9", "admin")].every(canMentionEveryone)).toBe(true);
    expect([of("9", "mod"), of("9")].some(canMentionEveryone)).toBe(false);
  });
  it("nadie actúa sobre un igual o superior", () => {
    expect(canActOn(Level.Mod, Level.Member)).toBe(true);
    expect(canActOn(Level.Mod, Level.Mod)).toBe(false);
    expect(canActOn(Level.Admin, Level.Owner)).toBe(false);
  });
  it("de los roles creados, solo Admin tiene Mention Everyone", () => {
    expect(ROLES.filter((r) => r.permissions.includes(P.MentionEveryone)).map((r) => r.key)).toEqual(["admin"]);
  });
});

describe("canales", () => {
  const channels = CATEGORIES.flatMap((c) => c.channels);
  const visibleToNewcomer = channels.filter(
    (c) => !overwritesFor(c.access, "all", { verificado: "v" })[0]!.deny.includes(P.ViewChannel),
  );
  it("son exactamente 13", () => expect(channels).toHaveLength(13));
  it("sin verificar solo se ven verificar e info", () =>
    expect(visibleToNewcomer.map((c) => c.key)).toEqual(["verificar", "info"]));
});

describe("verificación", () => {
  const now = Date.UTC(2026, 11, 28);
  const old = now - 30 * 86_400_000;
  it("manda a revisión cuentas nuevas o sospechosas", () => {
    expect(reviewReason({ createdTimestamp: now - 1000, hasAvatar: true, name: "ana" }, now)).toContain("3 días");
    expect(reviewReason({ createdTimestamp: old, hasAvatar: false, name: "free-nitro" }, now)).toContain("sospechoso");
    expect(reviewReason({ createdTimestamp: old, hasAvatar: false, name: "ana" }, now)).toBeNull();
  });
  it("bloquea 10 minutos al tercer fallo", () => {
    expect(afterFailure(0, now).left).toBe(2);
    expect(afterFailure(2, now).lockedUntil?.getTime()).toBe(now + 600_000);
  });
  it("baraja sin perder opciones", () => expect(shuffled([1, 2, 3, 4]).sort()).toEqual([1, 2, 3, 4]));
});

describe("variables", () => {
  const base = { DISCORD_TOKEN: "x", DATABASE_URL: "postgresql://a:b@c:5432/d" };
  it("usa los IDs del servidor por defecto", () => expect(loadEnv(base).GUILD_ID).toBe("1587227801264726029"));
  it("acepta los nombres alternativos", () =>
    expect(loadEnv({ ...base, DISCORD_GUILD_ID: "123456789012345678" }).GUILD_ID).toBe("123456789012345678"));
  it("explica qué falta", () => expect(() => loadEnv({})).toThrow(/DISCORD_TOKEN: falta.*DATABASE_URL: falta/));
});
