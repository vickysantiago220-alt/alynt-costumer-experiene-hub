import { createHash } from "node:crypto";

type WindowRecord = { count: number; resetAt: number; touchedAt: number };

/** Process-local fallback. Production deployments must replace this with shared storage. */
export class LoginRateLimiter {
  private readonly windows = new Map<string, WindowRecord>();
  constructor(private readonly maxAttempts = 8, private readonly windowMs = 15 * 60 * 1000, private readonly maxEntries = 10_000) {}

  private key(email: string): string {
    return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
  }

  isBlocked(email: string, now = Date.now()): { blocked: boolean; retryAfterSeconds: number } {
    const key = this.key(email);
    const record = this.windows.get(key);
    if (!record || record.resetAt <= now) {
      this.windows.delete(key);
      return { blocked: false, retryAfterSeconds: 0 };
    }
    record.touchedAt = now;
    return { blocked: record.count >= this.maxAttempts, retryAfterSeconds: Math.max(1, Math.ceil((record.resetAt - now) / 1000)) };
  }

  recordFailure(email: string, now = Date.now()): void {
    const key = this.key(email);
    let record = this.windows.get(key);
    if (!record || record.resetAt <= now) record = { count: 0, resetAt: now + this.windowMs, touchedAt: now };
    record.count += 1;
    record.touchedAt = now;
    this.windows.set(key, record);
    if (this.windows.size > this.maxEntries) {
      const oldest = [...this.windows.entries()].sort((a, b) => a[1].touchedAt - b[1].touchedAt).slice(0, Math.ceil(this.maxEntries * 0.1));
      oldest.forEach(([oldKey]) => this.windows.delete(oldKey));
    }
  }

  clear(email: string): void { this.windows.delete(this.key(email)); }
}

export const loginRateLimiter = new LoginRateLimiter();
