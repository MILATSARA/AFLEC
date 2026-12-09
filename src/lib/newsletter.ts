import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** Jeton de confirmation à usage unique : on ne stocke que son empreinte. */
export function makeToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Forme attendue d'un jeton (base64url de 32 octets) : évite d'interroger la base avec n'importe quoi. */
export function looksLikeToken(value: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(value);
}

/** Signature du lien de désinscription : HMAC(id) avec un secret serveur. */
export function signUnsubscribe(id: string, secret: string): string {
  return createHmac("sha256", secret).update(`unsub:${id}`).digest("base64url");
}

export function verifyUnsubscribe(id: string, sig: string, secret: string): boolean {
  if (!secret || !sig) return false;
  const expected = Buffer.from(signUnsubscribe(id, secret));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Phrase à saisir dans l'admin pour un envoi réel : aucun envoi n'est automatique. */
export const REAL_SEND_PHRASE = "ENVOYER";

/** Au plus 5 adresses différentes par heure et par empreinte d'IP. */
export const SUBSCRIBE_MAX_PER_HOUR = 5;
/** Un jeton de confirmation est valable 7 jours. */
export const TOKEN_TTL_MS = 7 * 24 * 3600_000;
/** Pas de nouvel e-mail de confirmation à la même adresse avant 10 minutes. */
export const RESEND_THROTTLE_MS = 10 * 60_000;

export function tokenExpired(sentAt: string | null | undefined, nowMs: number): boolean {
  if (!sentAt) return true;
  const t = Date.parse(sentAt);
  return !Number.isFinite(t) || nowMs - t > TOKEN_TTL_MS;
}

export function throttled(sentAt: string | null | undefined, nowMs: number): boolean {
  if (!sentAt) return false;
  const t = Date.parse(sentAt);
  return Number.isFinite(t) && nowMs - t < RESEND_THROTTLE_MS;
}

const trim = (base: string) => base.replace(/\/$/, "");

export function confirmUrl(base: string, locale: string, token: string): string {
  return `${trim(base)}/${locale}/newsletter/confirmer?token=${encodeURIComponent(token)}`;
}

/** Page avec bouton (lien dans le corps de l'e-mail). */
export function unsubscribePageUrl(base: string, locale: string, id: string, secret: string): string {
  return `${trim(base)}/${locale}/newsletter/desinscription?id=${encodeURIComponent(id)}&sig=${signUnsubscribe(id, secret)}`;
}

/** Point d'entrée POST « un clic » (en-tête List-Unsubscribe, RFC 8058). */
export function unsubscribeApiUrl(base: string, id: string, secret: string): string {
  return `${trim(base)}/api/newsletter/unsubscribe?id=${encodeURIComponent(id)}&sig=${signUnsubscribe(id, secret)}`;
}

export function listUnsubscribeHeaders(apiUrl: string): Record<string, string> {
  return {
    "List-Unsubscribe": `<${apiUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}
