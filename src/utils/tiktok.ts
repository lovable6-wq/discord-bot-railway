import { UserError } from "./errors.js";

export interface TikTokLink {
  url: string;
  /** Identidad estable del vídeo para detectar duplicados */
  key: string;
  short: boolean;
}

const HOSTS = new Set(["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"]);
const URL_PATTERN = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*tiktok\.com\/[^\s<>|)\]]+/i;

export function extractTikTokUrl(text: string): string | null {
  return text.match(URL_PATTERN)?.[0] ?? null;
}

function toUrl(raw: string): URL | null {
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!HOSTS.has(url.hostname.toLowerCase()) || url.username || url.password || url.port) return null;
    return url;
  } catch {
    return null;
  }
}

export function parseTikTok(raw: string): TikTokLink | null {
  const url = toUrl(raw.trim());
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  const path = url.pathname.replace(/\/+$/, "");

  const video = path.match(/^\/@([\w.-]+)\/(video|photo)\/(\d{6,25})$/);
  if (video) {
    return { url: `https://www.tiktok.com/@${video[1]}/${video[2]}/${video[3]}`, key: `video:${video[3]}`, short: false };
  }
  const short =
    host === "vm.tiktok.com" || host === "vt.tiktok.com"
      ? path.match(/^\/([\w-]{5,20})$/)
      : path.match(/^\/t\/([\w-]{5,20})$/);
  if (short) {
    const clean = host.startsWith("v") && host !== "www.tiktok.com" ? `https://${host}/${short[1]}/` : `https://www.tiktok.com/t/${short[1]}/`;
    return { url: clean, key: `short:${short[1]}`, short: true };
  }
  return null;
}

export function parseProfile(raw: string): string | null {
  const url = toUrl(raw.trim());
  const match = url?.pathname.replace(/\/+$/, "").match(/^\/@([\w.-]{2,30})$/);
  return match ? `https://www.tiktok.com/@${match[1]}` : null;
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Sigue las redirecciones de un enlace corto, solo dentro de tiktok.com, para
 * detectar duplicados. Si TikTok no responde se conserva el enlace corto.
 */
export async function resolveTikTok(raw: string, fetcher: Fetcher = fetch): Promise<TikTokLink> {
  const link = parseTikTok(raw);
  if (!link) {
    throw new UserError(
      "Ese enlace no es un vídeo de TikTok válido. Usa «Compartir → Copiar enlace» en TikTok, por ejemplo `https://www.tiktok.com/@usuario/video/123…`.",
    );
  }
  if (!link.short) return link;
  let current = link.url;
  try {
    for (let hop = 0; hop < 3; hop++) {
      const response = await fetcher(current, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(4000) });
      const location = response.headers.get("location");
      if (!location) break;
      const next = toUrl(new URL(location, current).toString());
      if (!next) break;
      const parsed = parseTikTok(next.toString());
      if (parsed && !parsed.short) return parsed;
      current = next.toString();
    }
  } catch {
    return link;
  }
  return link;
}
