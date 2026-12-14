import "server-only";
import { createHmac } from "node:crypto";

/**
 * Jeton de suivi déterministe, dérivé de la clé d'idempotence de la souscription par HMAC : une double validation
 * retrouve le même lien, et les e-mails suivants (facture, rappel) peuvent le reconstruire sans le stocker en clair.
 * La base ne conserve que son empreinte.
 */
export function subscriptionTokenFor(idempotencyKey: string): string {
  const secret = process.env.NEWSLETTER_SECRET;
  if (!secret) throw new Error("secret serveur absent");
  return createHmac("sha256", secret).update(`subscription-token:${idempotencyKey}`).digest("base64url");
}
