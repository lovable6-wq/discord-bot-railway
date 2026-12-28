import { describe, expect, it } from "vitest";
import { db } from "../src/database/client.js";
import { activeBooster, claimFeatured, featuredAvailability, setBoostState } from "../src/modules/boosters/service.js";
import { decideFeatured, getQuota, markFailed, requestFeatured, reservePromotion } from "../src/modules/promotions/service.js";
import { setLevel } from "../src/modules/security/service.js";
import { updateSettings } from "../src/services/settings.js";
import { parseTikTok, resolveTikTok } from "../src/utils/tiktok.js";
import { newId } from "./fake.js";

const url = (n: number | string) => `https://www.tiktok.com/@ana/video/74000000000000${String(n).padStart(4, "0")}`;
const at = (seconds: number) => new Date(Date.UTC(2027, 0, 1) + seconds * 1000);

describe("enlaces", () => {
  it("normaliza y rechaza", async () => {
    expect(parseTikTok(`${url(1)}?is_from_webapp=1&sender=x`)?.url).toBe(url(1));
    expect(parseTikTok("vm.tiktok.com/ZMabc123/")?.key).toBe("short:ZMabc123");
    for (const bad of ["https://tiktok.com.evil.com/@a/video/7400000000000000001", "https://youtube.com/watch?v=1", "https://www.tiktok.com/@ana", "hola"]) {
      expect(parseTikTok(bad)).toBeNull();
    }
    await expect(resolveTikTok("https://example.com")).rejects.toThrow("no es un vídeo");
  });
  it("resuelve enlaces cortos sin salir de TikTok", async () => {
    const good = await resolveTikTok("https://vm.tiktok.com/ZMabc123/", async () => new Response(null, { status: 301, headers: { location: url(2) } }));
    expect(good.url).toBe(url(2));
    const evil = await resolveTikTok("https://vm.tiktok.com/ZMabc123/", async () => new Response(null, { status: 301, headers: { location: "http://127.0.0.1/" } }));
    expect(evil.key).toBe("short:ZMabc123");
  });
});

describe("promociones", () => {
  it("cooldown de 2 min, límite de 4 en 8 h y duplicados", async () => {
    const [guild, user, other] = [newId(), newId(), newId()];
    await reservePromotion(guild, user, url(10), { now: at(0) });
    await expect(reservePromotion(guild, user, url(11), { now: at(60) })).rejects.toThrow("Espera");
    await expect(reservePromotion(guild, other, `${url(10)}?x=1`, { now: at(60) })).rejects.toThrow("ya se publicó");
    for (const [i, t] of [[11, 121], [12, 242], [13, 363]] as const) await reservePromotion(guild, user, url(i), { now: at(t) });
    await expect(reservePromotion(guild, user, url(14), { now: at(600) })).rejects.toThrow("límite de 4");
    await reservePromotion(guild, user, url(14), { now: at(8 * 3600 + 1) });
  });

  it("dos envíos simultáneos solo aceptan uno", async () => {
    const [guild, user] = [newId(), newId()];
    const results = await Promise.allSettled([1, 2, 3].map((n) => reservePromotion(guild, user, url(20 + n), { now: at(0) })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const same = await Promise.allSettled([newId(), newId()].map((u) => reservePromotion(guild, u, url(30), { now: at(0) })));
    expect(same.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("un fallo al publicar libera el vídeo y el cupo", async () => {
    const [guild, user] = [newId(), newId()];
    const first = await reservePromotion(guild, user, url(40));
    await markFailed(first.id);
    expect((await getQuota(guild, user)).used).toBe(0);
    await reservePromotion(guild, user, url(40));
  });

  it("límites configurables y bloqueo en emergencia", async () => {
    const [guild, user] = [newId(), newId()];
    await updateSettings(guild, (s) => { s.promotions.limit = 1; s.promotions.cooldownSeconds = 0; });
    await reservePromotion(guild, user, url(50));
    await expect(reservePromotion(guild, user, url(51))).rejects.toThrow("límite de 1");
    await setLevel(guild, "EMERGENCY", null, "prueba");
    await expect(reservePromotion(guild, newId(), url(52))).rejects.toThrow("emergencia");
    await setLevel(guild, "NORMAL", null, "prueba");
    await reservePromotion(guild, newId(), url(52));
    await expect(updateSettings(guild, (s) => { s.promotions.limit = -3; })).rejects.toThrow();
  });

  it("un destacado no se aprueba dos veces", async () => {
    const [guild, user] = [newId(), newId()];
    const p = await requestFeatured({ guildId: guild, userId: user, url: url(60), type: "FEATURED", consented: true, requestedBy: user });
    const results = await Promise.allSettled([decideFeatured(guild, p.id, "a", true), decideFeatured(guild, p.id, "b", true)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const unconsented = await requestFeatured({ guildId: guild, userId: user, url: url(61), type: "ADMIN", consented: false, requestedBy: "admin" });
    await expect(decideFeatured(guild, unconsented.id, "a", true)).rejects.toThrow();
  });
});

describe("boosters", () => {
  it("detecta impulso y pérdida una sola vez y conserva el historial", async () => {
    const [guild, user] = [newId(), newId()];
    expect(await setBoostState(guild, user, new Date())).toBe("started");
    expect(await setBoostState(guild, user, new Date())).toBe("unchanged");
    expect((await getQuota(guild, user)).limit).toBe(6);
    const request = (n: number) => claimFeatured(guild, user, async () => (await requestFeatured({ guildId: guild, userId: user, url: url(n), type: "BOOSTER", consented: true, requestedBy: user })).id);
    const first = await request(70);
    await expect(request(71)).rejects.toThrow("siguiente");
    await decideFeatured(guild, first, "admin", false);
    expect((await featuredAvailability(guild, user)).available).toBe(true);
    expect(await setBoostState(guild, user, null)).toBe("ended");
    expect(await activeBooster(guild, user)).toBeNull();
    expect((await getQuota(guild, user)).limit).toBe(4);
    await expect(request(72)).rejects.toThrow("impulsan");
    expect(await db.booster.count({ where: { guildId: guild, userId: user } })).toBe(1);
  });
});
