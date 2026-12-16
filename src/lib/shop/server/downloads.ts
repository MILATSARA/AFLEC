import "server-only";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashToken, looksLikeToken } from "@/lib/newsletter";

export const PRODUCTS_BUCKET = "products";

export type DownloadFailure = "invalid" | "expired" | "exhausted" | "unpaid" | "missing";
export type DownloadResult = { ok: true; url: string; remaining: number } | { ok: false; reason: DownloadFailure };

function failureOf(message: string): DownloadFailure {
  if (message.includes("expiré")) return "expired";
  if (message.includes("épuisés")) return "exhausted";
  if (message.includes("non réglée") || message.includes("non confirmée")) return "unpaid";
  if (message.includes("fichier introuvable")) return "missing";
  return "invalid";
}

/**
 * Seule porte d'entrée vers les fichiers : la base vérifie le droit (jeton, expiration, nombre de téléchargements,
 * commande réglée), compte le téléchargement et renvoie le chemin ; le serveur délivre alors une URL signée de
 * 60 secondes. Le bucket est privé : aucune URL publique n'existe.
 *
 * `token` : jeton du lien reçu par e-mail. `null` : l'appelant a DÉJÀ établi que le droit appartient à la session
 * connectée (lecture par la sécurité par ligne) ; ce mode ne doit jamais être atteint depuis une entrée publique.
 */
export async function resolveDownload(
  grantId: string,
  token: string | null,
  fileIndex: number,
  now: Date = new Date(),
): Promise<DownloadResult> {
  if (!z.uuid().safeParse(grantId).success) return { ok: false, reason: "invalid" };
  if (token !== null && !looksLikeToken(token)) return { ok: false, reason: "invalid" };
  if (!Number.isInteger(fileIndex) || fileIndex < 0 || fileIndex > 50) return { ok: false, reason: "missing" };

  const db = createAdminClient();
  const { data, error } = await db.rpc("consume_download", {
    p_grant_id: grantId,
    // null : le droit a déjà été rattaché à la session connectée (les types générés ne connaissent pas les paramètres nuls).
    p_token_hash: (token === null ? null : hashToken(token)) as string,
    p_file_index: fileIndex,
    p_now: now.toISOString(),
  });
  if (error || !data) return { ok: false, reason: failureOf(error?.message ?? "") };
  const r = data as { path: string; name: string; remaining: number };
  const { data: signed } = await db.storage.from(PRODUCTS_BUCKET).createSignedUrl(r.path, 60, { download: r.name });
  if (!signed?.signedUrl) return { ok: false, reason: "missing" };
  return { ok: true, url: signed.signedUrl, remaining: r.remaining };
}
