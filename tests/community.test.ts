import { describe, expect, it } from "vitest";
import { db } from "../src/database/client.js";
import { checkEveryone, createDraft, finishAnnouncement, reserveAnnouncement, setMention } from "../src/modules/announcements/service.js";
import { closeWeek, expireClaims, pendingClaim, ranking, redeemClaim, reverseEntry, reviewContribution, submitContribution } from "../src/modules/rewards/service.js";
import { buildTranscript, claimTicket, closeTicket, recordMessage, reopenTicket, reserveTicket } from "../src/modules/tickets/service.js";
import { nextMonday, weekKey } from "../src/utils/time.js";
import { newId } from "./fake.js";

const zone = "America/Mexico_City";

describe("tickets", () => {
  it("evita duplicados, reclama, cierra, transcribe y reabre", async () => {
    const [guild, user, staff] = [newId(), newId(), newId()];
    const results = await Promise.allSettled([reserveTicket(guild, user, "general", false), reserveTicket(guild, user, "general", false)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const ticket = (await db.ticket.findFirstOrThrow({ where: { guildId: guild } }));
    await reserveTicket(guild, user, "booster", true);
    await claimTicket(guild, ticket.id, staff);
    await expect(claimTicket(guild, ticket.id, newId())).rejects.toThrow("Ya lo atiende");
    await recordMessage(ticket.id, { id: newId(), authorId: user, authorTag: "ana", content: "necesito ayuda", createdAt: new Date() });
    const closed = await closeTicket(guild, ticket.id, staff, "resuelto");
    await expect(closeTicket(guild, ticket.id, staff, "otra")).rejects.toThrow("cerrado");
    expect(await buildTranscript(closed, staff)).toContain("ana: necesito ayuda");
    expect((await reopenTicket(guild, ticket.id, staff)).status).toBe("OPEN");
  });
});

describe("recompensas", () => {
  it("zona de México: la semana cambia el lunes a las 00:00 locales", () => {
    expect(weekKey(new Date("2027-01-04T05:59:00Z"), zone)).toBe("2026-12-28");
    expect(weekKey(new Date("2027-01-04T06:00:00Z"), zone)).toBe("2027-01-04");
    expect(nextMonday(new Date("2027-01-01T00:00:00Z"), zone).toISOString()).toBe("2027-01-04T06:00:00.000Z");
  });

  it("valida, desempata, cierra una sola vez, expira y reasigna", async () => {
    const [guild, a, b, staff] = [newId(), "111111111111111111", "222222222222222222", newId()];
    const now = new Date("2027-01-06T12:00:00Z");
    const week = weekKey(now, zone);
    for (const user of [a, b]) {
      const entry = await submitContribution(guild, user, "feedback", "ayudé", now);
      await expect(reviewContribution(guild, entry.id, user, true)).rejects.toThrow("propia");
      await reviewContribution(guild, entry.id, staff, true);
      await expect(reviewContribution(guild, entry.id, staff, true)).rejects.toThrow("ya fue revisada");
    }
    const results = await Promise.all([closeWeek(guild, week, now, () => 1), closeWeek(guild, week, now, () => 1)]);
    expect(results.filter((r) => r.winner)).toHaveLength(1);
    expect((await closeWeek(guild, week, now)).alreadyClosed).toBe(true);
    const winner = await db.weeklyWinner.findFirstOrThrow({ where: { guildId: guild } });
    expect(winner.userId).toBe(b);
    expect(winner.tiedIds).toEqual([a, b]);
    expect(await db.weeklyWinner.count({ where: { guildId: guild } })).toBe(1);

    const later = new Date(now.getTime() + 49 * 3600_000);
    await expireClaims(later);
    await expireClaims(later);
    expect(await db.weeklyWinner.count({ where: { guildId: guild } })).toBe(2);
    expect(await pendingClaim(guild, b, later)).toBeNull();
    const claim = await db.rewardClaim.findFirstOrThrow({ where: { guildId: guild, userId: a } });
    await db.rewardClaim.update({ where: { id: claim.id }, data: { expiresAt: new Date(Date.now() + 60_000) } });
    await redeemClaim(guild, a, async () => 1);
    await expect(redeemClaim(guild, a, async () => 2)).rejects.toThrow("pendiente");
  });

  it("consistencia +10 y correcciones por movimiento compensatorio", async () => {
    const [guild, user, staff] = [newId(), newId(), newId()];
    const days = ["2027-01-05", "2027-01-06", "2027-01-07"].map((d) => new Date(`${d}T18:00:00Z`));
    for (const day of days) {
      const e = await submitContribution(guild, user, "review", "rev", day);
      await reviewContribution(guild, e.id, staff, true);
    }
    const week = weekKey(days[0]!, zone);
    await closeWeek(guild, week);
    expect((await ranking(guild, week))[0]!.points).toBe(19);
    const first = await db.pointsHistory.findFirstOrThrow({ where: { guildId: guild, kind: "review" } });
    await reverseEntry(guild, first.id, staff, "error");
    await expect(reverseEntry(guild, first.id, staff, "otra")).rejects.toThrow("ya se revirtió");
    expect((await ranking(guild, week))[0]!.points).toBe(16);
    expect(await db.pointsHistory.count({ where: { guildId: guild } })).toBe(5);
  });
});

describe("menciones globales", () => {
  it("máximo una @everyone por semana y sin doble publicación", async () => {
    const [guild, admin] = [newId(), newId()];
    const make = async () => {
      const d = await createDraft({ guildId: guild, type: "info", title: "t", body: "b", authorId: admin });
      return setMention(guild, d.id, "EVERYONE");
    };
    const [one, two] = [await make(), await make()];
    const results = await Promise.allSettled([reserveAnnouncement(guild, one.id, admin), reserveAnnouncement(guild, two.id, admin)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const winner = results[0]!.status === "fulfilled" ? one : two;
    await finishAnnouncement(winner.id, "1", admin);
    await expect(reserveAnnouncement(guild, winner.id, admin)).rejects.toThrow("ya fue publicado");
    await expect(checkEveryone(guild, "anuncios")).rejects.toThrow("máximo");
    await expect(checkEveryone(guild, "conversacion")).rejects.toThrow("no permite");
    await checkEveryone(guild, "anuncios", new Date(Date.now() + 8 * 86400_000));
  });
});
