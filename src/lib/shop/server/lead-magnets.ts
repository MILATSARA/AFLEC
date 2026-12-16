import "server-only";
import { randomUUID } from "node:crypto";
import { site } from "@/config/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashToken, looksLikeToken, makeToken } from "@/lib/newsletter";
import { isRateLimited } from "@/lib/rate-limit";
import { formatDate } from "@/lib/format";
import { pickLabel } from "@/lib/i18n-server";
import { notify } from "@/lib/notify";
import { sendMail } from "@/lib/resend/send";
import { signupConfirmMail, signupLinksMail } from "@/lib/resend/templates-shop";
import { toLocale } from "@/lib/commercial/server/data";
import {
  grantExpiry,
  grantPageUrl,
  maxDownloadsFor,
  parseFiles,
  signupConfirmUrl,
  signupSchema,
  SIGNUP_LINK_VALID_MS,
  SIGNUP_MAX_PER_HOUR,
  SIGNUP_RESEND_AFTER_MS,
} from "../products";
import { renewSignupGrant } from "./grants";
import { grantTokenFor } from "./tokens";

export type SignupResult =
  | { ok: true }
  | { ok: false; code: "invalid"; errors: Record<string, string> }
  | { ok: false; code: "rate" | "unavailable" | "generic" };

/**
 * Demande d'une ressource gratuite (double consentement, comme la newsletter). La réponse est neutre : on ne révèle
 * pas si l'adresse s'était déjà inscrite. Rien n'est livré avant le clic de confirmation envoyé par e-mail.
 */
export async function requestSignup(raw: unknown, ctx: { ipHash: string }, now: Date = new Date()): Promise<SignupResult> {
  const parsed = signupSchema.safeParse(raw);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path.join("."))] = i.message;
    return { ok: false, code: "invalid", errors };
  }
  const input = parsed.data;
  try {
    const db = createAdminClient();
    const { data: product } = await db
      .from("products")
      .select("id,title")
      .eq("slug", input.slug)
      .eq("active", true)
      .eq("kind", "gratuit")
      .maybeSingle();
    if (!product) return { ok: false, code: "unavailable" };

    const { data: existing } = await db
      .from("lead_magnet_signups")
      .select("id,confirmed_at,token_sent_at")
      .eq("email", input.email)
      .eq("product_id", product.id)
      .maybeSingle();
    // Un e-mail vient de partir : on ne renvoie rien (même réponse neutre).
    if (existing?.token_sent_at && now.getTime() - new Date(existing.token_sent_at).getTime() < SIGNUP_RESEND_AFTER_MS) return { ok: true };

    const since = new Date(now.getTime() - 3600_000).toISOString();
    const { count } = await db
      .from("lead_magnet_signups")
      .select("id", { count: "exact", head: true })
      .eq("ip_hash", ctx.ipHash)
      .gte("token_sent_at", since);
    if (isRateLimited(count ?? 0, SIGNUP_MAX_PER_HOUR)) return { ok: false, code: "rate" };

    const locale = input.locale;
    const title = pickLabel(product.title, locale);

    if (existing?.confirmed_at) {
      // Déjà confirmé : on renvoie le lien (renouvelé s'il a expiré ou s'il est épuisé, trois fois au plus).
      const renewed = await renewSignupGrant(existing.id, now);
      const { data: grant } = await db.from("download_grants").select("id,expires_at").eq("signup_id", existing.id).maybeSingle();
      await db
        .from("lead_magnet_signups")
        .update({ token_sent_at: now.toISOString(), ip_hash: ctx.ipHash })
        .eq("id", existing.id);
      if (grant && renewed !== "limit") {
        await sendMail(
          input.email,
          signupLinksMail(locale, {
            title,
            url: grantPageUrl(site.url, locale, grant.id, grantTokenFor(grant.id)),
            expires: formatDate(grant.expires_at, locale),
          }),
        );
      }
      return { ok: true };
    }

    const { token, hash } = makeToken();
    const fields = { locale, token_hash: hash, token_sent_at: now.toISOString(), ip_hash: ctx.ipHash };
    const { error } = existing
      ? await db.from("lead_magnet_signups").update(fields).eq("id", existing.id)
      : await db.from("lead_magnet_signups").insert({
          email: input.email,
          product_id: product.id,
          consent: true,
          consent_at: now.toISOString(),
          ...fields,
        });
    if (error) {
      console.error("[boutique] inscription non enregistrée");
      return { ok: false, code: "generic" };
    }
    await sendMail(input.email, signupConfirmMail(locale, { title, url: signupConfirmUrl(site.url, locale, token) }));
    return { ok: true };
  } catch {
    console.error("[boutique] erreur inattendue (inscription)");
    return { ok: false, code: "generic" };
  }
}

/** Ce que la page de confirmation peut afficher avant le clic (sans rien consommer). */
export async function previewSignupToken(token: string, now: Date = new Date()): Promise<{ title: unknown } | null> {
  if (!looksLikeToken(token)) return null;
  const { data } = await createAdminClient()
    .from("lead_magnet_signups")
    .select("token_sent_at, product:products(title)")
    .eq("token_hash", hashToken(token))
    .is("confirmed_at", null)
    .maybeSingle();
  if (!data?.token_sent_at || now.getTime() - new Date(data.token_sent_at).getTime() > SIGNUP_LINK_VALID_MS) return null;
  return { title: data.product?.title ?? {} };
}

export type ConfirmResult = { ok: true; grantId: string; token: string; locale: ReturnType<typeof toLocale> } | { ok: false; reason: "invalid" | "expired" };

/**
 * Confirmation par clic (le lien de l'e-mail n'affiche qu'un bouton : un robot de messagerie qui ouvre le lien ne
 * confirme rien). Le jeton est à usage unique, valable 7 jours ; le droit de téléchargement est créé une seule fois.
 */
export async function confirmSignup(token: string, now: Date = new Date()): Promise<ConfirmResult> {
  if (!looksLikeToken(token)) return { ok: false, reason: "invalid" };
  const db = createAdminClient();
  const { data: s } = await db
    .from("lead_magnet_signups")
    .select("id,email,locale,token_sent_at,product_id, product:products(title,files)")
    .eq("token_hash", hashToken(token))
    .is("confirmed_at", null)
    .maybeSingle();
  if (!s || !s.token_sent_at) return { ok: false, reason: "invalid" };
  if (now.getTime() - new Date(s.token_sent_at).getTime() > SIGNUP_LINK_VALID_MS) return { ok: false, reason: "expired" };

  // Une seule requête gagne : le jeton est effacé dans la même mise à jour.
  const { data: won } = await db
    .from("lead_magnet_signups")
    .update({ confirmed_at: now.toISOString(), token_hash: null })
    .eq("id", s.id)
    .is("confirmed_at", null)
    .select("id");
  if (!won || won.length === 0) return { ok: false, reason: "invalid" };

  let grantId: string;
  const files = parseFiles(s.product?.files).length;
  const id = randomUUID();
  const { error } = await db.from("download_grants").insert({
    id,
    signup_id: s.id,
    product_id: s.product_id,
    token_hash: hashToken(grantTokenFor(id)),
    expires_at: grantExpiry(now).toISOString(),
    max_downloads: maxDownloadsFor(files),
  });
  if (error) {
    const { data: existing } = await db.from("download_grants").select("id").eq("signup_id", s.id).maybeSingle();
    if (!existing) return { ok: false, reason: "invalid" };
    grantId = existing.id;
  } else {
    grantId = id;
  }

  const locale = toLocale(s.locale);
  const { data: g } = await db.from("download_grants").select("expires_at").eq("id", grantId).maybeSingle();
  await notify({
    kind: "lead_magnet_links",
    entityId: s.id,
    to: s.email,
    locale,
    mail: signupLinksMail(locale, {
      title: pickLabel(s.product?.title, locale),
      url: grantPageUrl(site.url, locale, grantId, grantTokenFor(grantId)),
      expires: formatDate(g?.expires_at ?? grantExpiry(now), locale),
    }),
  });
  return { ok: true, grantId, token: grantTokenFor(grantId), locale };
}
