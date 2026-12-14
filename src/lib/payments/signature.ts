import { createHmac, timingSafeEqual } from "node:crypto";

export function hmacHex(secret: string, body: string): string {
  return createHmac("sha256", secret).update(body, "utf8").digest("hex");
}

/**
 * Vérifie une signature HMAC-SHA256 (hexadécimale, préfixe « sha256= » toléré) en temps constant.
 * Sans secret configuré ou sans signature : refus (on échoue toujours du côté fermé).
 */
export function verifyHmac(secret: string | undefined, body: string, signature: string | null | undefined): boolean {
  if (!secret || !signature) return false;
  const expected = hmacHex(secret, body);
  const given = signature.trim().toLowerCase().replace(/^sha256=/, "");
  if (given.length !== expected.length || !/^[0-9a-f]+$/.test(given)) return false;
  return timingSafeEqual(Buffer.from(given, "utf8"), Buffer.from(expected, "utf8"));
}
