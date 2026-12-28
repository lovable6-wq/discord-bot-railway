/** Reglas puras de la verificación. */
import { VERIFY } from "../../config/constants.js";

export function shuffled<T>(items: T[], random = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function reviewReason(
  user: { createdTimestamp: number; hasAvatar: boolean; name: string },
  now = Date.now(),
): string | null {
  if (now - user.createdTimestamp < VERIFY.minAccountAgeMs) return "cuenta de menos de 3 días";
  if (!user.hasAvatar && VERIFY.suspiciousName.test(user.name)) return "sin avatar y nombre sospechoso";
  return null;
}

export function afterFailure(attempts: number, now = Date.now()) {
  const total = attempts + 1;
  return total >= VERIFY.maxAttempts
    ? { attempts: 0, lockedUntil: new Date(now + VERIFY.lockMs), left: 0 }
    : { attempts: total, lockedUntil: null, left: VERIFY.maxAttempts - total };
}
