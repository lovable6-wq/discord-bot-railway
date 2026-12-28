export const COLORS = { base: 0x0b0b0d, accent: 0xc0c0c0, ok: 0x2ecc71, error: 0xe74c3c, warn: 0xf1c40f };
export const BRAND = "𝐍𝐎𝐗 𝐂𝐑𝐄𝐖";
export const FOOTER = `${BRAND} · sistema automático`;
export const VERSION = "1.0.0";

export const VERIFY = {
  maxAttempts: 3,
  lockMs: 10 * 60_000,
  minAccountAgeMs: 3 * 24 * 60 * 60_000,
  kickAfterMs: 24 * 60 * 60_000,
  emojis: ["🌙", "⭐", "🔥", "🎬"],
  target: "🌙",
  suspiciousName: /(free|nitro|gift|airdrop|crypto|support|admin|mod\b|\d{5,})/i,
};

export const TIKTOK_NOTICE =
  "TikTok prohíbe la interacción artificial. Aquí no se compran ni se automatizan likes, seguidores, vistas o comentarios.";
