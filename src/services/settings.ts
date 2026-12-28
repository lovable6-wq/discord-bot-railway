import { z } from "zod";
import { db, withLock } from "../database/client.js";

const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);
const flag = (def = true) => z.boolean().default(def);

export const MODULE_NAMES = {
  promotions: "Promociones",
  boosters: "Boosters",
  announcements: "Anuncios",
  tickets: "Tickets",
  rewards: "Recompensas",
  security: "Anti-Raid",
  welcome: "Bienvenida",
  verification: "Verificación obligatoria",
} as const;
export type ModuleName = keyof typeof MODULE_NAMES;

export const settingsSchema = z.object({
  modules: z
    .object({
      promotions: flag(),
      boosters: flag(),
      announcements: flag(),
      tickets: flag(),
      rewards: flag(),
      security: flag(),
      welcome: flag(),
      verification: flag(),
    })
    .default({}),
  timezone: z.string().default(process.env.TIMEZONE || "America/Mexico_City"),
  promotions: z
    .object({
      cooldownSeconds: int(0, 86400, 120),
      limit: int(1, 100, 4),
      windowHours: int(1, 168, 8),
      featuredDays: int(1, 30, 7),
    })
    .default({}),
  notifications: z
    .object({
      dmOnPublish: flag(),
      dmOnBoost: flag(),
      dmOnTicket: flag(),
    })
    .default({}),
  mentions: z
    .object({
      everyonePerWeek: int(0, 7, 1),
      minHoursBetween: int(0, 168, 24),
      channels: z.array(z.string()).default(["anuncios", "videos-destacados", "promociones-especiales"]),
      /** IDs de roles que además de los administradores pueden aprobar */
      approverRoleIds: z.array(z.string()).default([]),
    })
    .default({}),
  rewards: z
    .object({
      feedback: int(0, 100, 5),
      spamReport: int(0, 100, 5),
      helpNewMember: int(0, 100, 5),
      review: int(0, 100, 3),
      evidence: int(0, 100, 2),
      consistency: int(0, 100, 10),
      consistencyDays: int(2, 7, 3),
      claimHours: int(1, 336, 48),
      reassign: flag(),
    })
    .default({}),
  tickets: z.object({ onePerCategory: flag() }).default({}),
  security: z
    .object({
      joinBurst: int(3, 200, 8),
      joinWindowSeconds: int(5, 600, 30),
      repeatLimit: int(3, 20, 4),
      messageBurst: int(4, 50, 8),
      mentionLimit: int(3, 50, 6),
      channelBurst: int(2, 50, 4),
      deleteSpam: flag(),
      blockInvites: flag(),
      newMemberHours: int(0, 168, 24),
      exemptIds: z.array(z.string()).default([]),
    })
    .default({}),
});

export type Settings = z.infer<typeof settingsSchema>;

export async function getSettings(guildId: string): Promise<Settings> {
  const row = await db.serverSettings.findUnique({ where: { guildId } });
  const parsed = settingsSchema.safeParse(row?.data ?? {});
  return parsed.success ? parsed.data : settingsSchema.parse({});
}

/** Ningún módulo actúa sobre un servidor hasta que un administrador lo instala. */
export async function isInstalled(guildId: string): Promise<boolean> {
  return Boolean((await db.serverSettings.findUnique({ where: { guildId } }))?.installedAt);
}

/** Aplica un cambio validado; los valores fuera de rango se rechazan. */
export async function updateSettings(guildId: string, mutate: (draft: Settings) => void): Promise<Settings> {
  return withLock(`settings:${guildId}`, async (tx) => {
    const row = await tx.serverSettings.findUnique({ where: { guildId } });
    const current = settingsSchema.parse(row?.data ?? {});
    mutate(current);
    const next = settingsSchema.parse(current);
    await tx.serverSettings.upsert({
      where: { guildId },
      create: { guildId, data: next },
      update: { data: next },
    });
    return next;
  });
}
