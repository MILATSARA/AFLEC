import { createHash } from "node:crypto";

export const MAX_LEADS_PER_HOUR = 3;
export const MIN_FILL_MS = 3000;

/** Empreinte d'IP : sha256(ip + sel). L'IP en clair n'est jamais stockée. */
export function hashIp(ip: string, salt: string): string {
  return createHash("sha256").update(ip + salt).digest("hex");
}

export function isRateLimited(recentCount: number, max = MAX_LEADS_PER_HOUR): boolean {
  return recentCount >= max;
}

/** Remplissage trop rapide = robot probable. */
export function filledTooFast(startedAtMs: number, nowMs: number, minMs = MIN_FILL_MS): boolean {
  if (!Number.isFinite(startedAtMs)) return true;
  return nowMs - startedAtMs < minMs;
}
