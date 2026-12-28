import { DateTime } from "luxon";

/** Clave de semana: fecha (YYYY-MM-DD) del lunes 00:00 local en que empezó. */
export function weekKey(date: Date, zone: string): string {
  return DateTime.fromJSDate(date, { zone }).startOf("week").toISODate()!;
}

export function previousWeekKey(date: Date, zone: string): string {
  return DateTime.fromJSDate(date, { zone }).startOf("week").minus({ weeks: 1 }).toISODate()!;
}

export function nextMonday(date: Date, zone: string): Date {
  return DateTime.fromJSDate(date, { zone }).startOf("week").plus({ weeks: 1 }).toJSDate();
}

export function isValidZone(zone: string): boolean {
  return DateTime.now().setZone(zone).isValid;
}

export const discordTime = (date: Date, style: "f" | "R" | "d" = "f") =>
  `<t:${Math.floor(date.getTime() / 1000)}:${style}>`;
