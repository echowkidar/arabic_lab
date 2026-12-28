// Stops password and PIN guessing. Counted in memory: the lab runs a single server process.
// Internet addresses are not used on purpose: a whole classroom can share one, and a PC in
// the lab network can pretend to have any other.
const WINDOW_MS = 5 * 60 * 1000;
const MAX_WRONG = 10;

const tries = new Map<string, { count: number; resetAt: number }>();

/**
 * Call BEFORE checking a password, so many tries sent at once are counted too.
 * Returns 0 when the password may be checked, otherwise the seconds to wait.
 */
export function startAttempt(key: string): number {
  const now = Date.now();
  const t = tries.get(key);
  if (t && t.resetAt > now) {
    if (t.count >= MAX_WRONG) return Math.ceil((t.resetAt - now) / 1000);
    t.count += 1;
    return 0;
  }
  for (const [k, old] of tries) if (old.resetAt <= now) tries.delete(k);
  tries.set(key, { count: 1, resetAt: now + WINDOW_MS });
  return 0;
}

/** The password was right, or a new one was set: start counting from zero (also for keys below this one). */
export function clearAttempts(key: string): void {
  for (const k of tries.keys()) if (k.startsWith(key)) tries.delete(k);
}

export function waitMessage(seconds: number): string {
  return `Too many wrong attempts. Try again in ${Math.ceil(seconds / 60)} minute(s).`;
}
