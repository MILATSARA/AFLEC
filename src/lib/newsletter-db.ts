import "server-only";
import { site } from "@/config/site";
import type { Locale } from "@/i18n/routing";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendMail } from "@/lib/resend/send";
import { newsletterConfirmMail } from "@/lib/resend/templates";
import {
  SUBSCRIBE_MAX_PER_HOUR,
  confirmUrl,
  hashToken,
  looksLikeToken,
  makeToken,
  throttled,
  tokenExpired,
  verifyUnsubscribe,
} from "@/lib/newsletter";
import { isRateLimited } from "@/lib/rate-limit";

export type SubscribeResult = "ok" | "rate" | "error";

/**
 * Demande d'inscription (double consentement). La réponse est neutre : on ne révèle pas
 * si l'adresse était déjà inscrite. Aucune ligne n'est « confirmée » avant le clic sur le lien.
 */
export async function requestSubscription(email: string, locale: Locale, ipHash: string): Promise<SubscribeResult> {
  const address = email.trim().toLowerCase();
  const now = Date.now();
  try {
    const db = createAdminClient();
    const { data: existing } = await db
      .from("newsletter_subscribers")
      .select("id,confirmed_at,unsubscribed_at,token_sent_at")
      .eq("email", address)
      .maybeSingle();

    if (existing?.confirmed_at && !existing.unsubscribed_at) return "ok"; // déjà inscrit
    if (existing && throttled(existing.token_sent_at, now)) return "ok"; // e-mail déjà envoyé à l'instant

    const since = new Date(now - 3600_000).toISOString();
    const { count } = await db
      .from("newsletter_subscribers")
      .select("id", { count: "exact", head: true })
      .eq("ip_hash", ipHash)
      .gte("token_sent_at", since);
    if (isRateLimited(count ?? 0, SUBSCRIBE_MAX_PER_HOUR)) return "rate";

    const { token, hash } = makeToken();
    const fields = {
      locale,
      token_hash: hash,
      token_sent_at: new Date(now).toISOString(),
      confirmed_at: null,
      unsubscribed_at: null,
      ip_hash: ipHash,
    };
    const { error } = existing
      ? await db.from("newsletter_subscribers").update(fields).eq("id", existing.id)
      : await db.from("newsletter_subscribers").insert({ email: address, ...fields });
    if (error) {
      console.error("[newsletter] enregistrement impossible");
      return "error";
    }
    await sendMail(address, newsletterConfirmMail(locale, confirmUrl(site.url, locale, token)));
    return "ok";
  } catch {
    console.error("[newsletter] erreur inattendue (inscription)");
    return "error";
  }
}

/** Confirme l'inscription : jeton valable 7 jours, à usage unique (l'empreinte est effacée). */
export async function confirmToken(token: string): Promise<boolean> {
  if (!looksLikeToken(token)) return false;
  try {
    const db = createAdminClient();
    const { data: row } = await db
      .from("newsletter_subscribers")
      .select("id,token_sent_at")
      .eq("token_hash", hashToken(token))
      .maybeSingle();
    if (!row || tokenExpired(row.token_sent_at, Date.now())) return false;
    const { error } = await db
      .from("newsletter_subscribers")
      .update({ confirmed_at: new Date().toISOString(), token_hash: null, unsubscribed_at: null })
      .eq("id", row.id);
    return !error;
  } catch {
    console.error("[newsletter] erreur inattendue (confirmation)");
    return false;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Désinscription : exige la signature HMAC du lien. */
export async function unsubscribeSigned(id: string, sig: string): Promise<boolean> {
  const secret = process.env.NEWSLETTER_SECRET ?? "";
  if (!UUID.test(id) || !verifyUnsubscribe(id, sig, secret)) return false;
  try {
    const db = createAdminClient();
    const { data, error } = await db
      .from("newsletter_subscribers")
      .update({ unsubscribed_at: new Date().toISOString(), token_hash: null })
      .eq("id", id)
      .select("id");
    return !error && (data?.length ?? 0) > 0;
  } catch {
    console.error("[newsletter] erreur inattendue (désinscription)");
    return false;
  }
}
