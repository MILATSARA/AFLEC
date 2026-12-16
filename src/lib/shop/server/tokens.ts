import "server-only";
import { createHmac } from "node:crypto";

/**
 * Jeton d'un droit de téléchargement, dérivé de son identifiant par HMAC : on peut le reconstruire pour les e-mails
 * sans jamais le stocker (la base ne conserve que son empreinte sha256), et il ne se devine pas sans le secret serveur.
 */
export function grantTokenFor(grantId: string): string {
  const secret = process.env.NEWSLETTER_SECRET;
  if (!secret) throw new Error("secret serveur absent");
  return createHmac("sha256", secret).update(`download-grant:${grantId}`).digest("base64url");
}
