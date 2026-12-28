/** Detección en memoria con ventanas deslizantes. No depende de Discord. */
import type { Settings } from "../../services/settings.js";

export class Window {
  private hits = new Map<string, number[]>();
  add(key: string, windowMs: number, now = Date.now()): number {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs);
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 5000) this.prune(now);
    return list.length;
  }
  private prune(now: number): void {
    for (const [key, list] of this.hits) if (now - (list.at(-1) ?? 0) > 600_000) this.hits.delete(key);
  }
}

const INVITE = /(?:discord\.gg|discord(?:app)?\.com\/invite)\/[\w-]+/i;
const SUSPICIOUS = /(free[-\s]?nitro|steamcommun[a-z]*ty\.(?!com\b)|dlscord|disc0rd|discord-?gifts?\.|nitro-?gift|grabify\.|iplogger\.|bit\.ly\/|tinyurl\.com\/|(?:followers?|likes?)[-\s]?(?:gratis|free)|https?:\/\/\d{1,3}(?:\.\d{1,3}){3}|https?:\/\/[^/\s]*xn--)/i;

export interface MessageFacts {
  guildId: string;
  userId: string;
  content: string;
  mentions: number;
  now?: number;
}

export interface Finding {
  type: "repeat" | "flood" | "mentions" | "invite" | "link";
  severity: "low" | "medium" | "high";
  detail: string;
}

export class Detector {
  private messages = new Window();
  private repeats = new Window();
  private events = new Window();

  inspect(facts: MessageFacts, config: Settings["security"]): Finding | null {
    const { guildId, userId, content, mentions, now = Date.now() } = facts;
    const who = `${guildId}:${userId}`;
    const flood = this.messages.add(who, 8000, now);
    const text = content.trim().toLowerCase();
    const same = text ? this.repeats.add(`${who}:${text.slice(0, 200)}`, 60_000, now) : 0;

    if (mentions >= config.mentionLimit) return { type: "mentions", severity: "high", detail: `${mentions} menciones en un mensaje` };
    if (SUSPICIOUS.test(content)) return { type: "link", severity: "high", detail: "Enlace o texto sospechoso" };
    if (config.blockInvites && INVITE.test(content)) return { type: "invite", severity: "medium", detail: "Invitación no autorizada" };
    if (same >= config.repeatLimit) return { type: "repeat", severity: "medium", detail: `Mensaje repetido ${same} veces` };
    if (flood >= config.messageBurst) return { type: "flood", severity: "medium", detail: `${flood} mensajes en 8 s` };
    return null;
  }

  /** Devuelve true justo al cruzar el umbral, para no alertar en cada evento siguiente. */
  burst(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
    return this.events.add(key, windowMs, now) === limit;
  }
}
