"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { isLocale, routing } from "@/i18n/routing";
import { filledTooFast } from "@/lib/rate-limit";
import { requestIpHash } from "@/lib/commercial/server/request";
import { confirmSignup, requestSignup } from "@/lib/shop/server/lead-magnets";
import { findGrantByToken, renewOrderGrant } from "@/lib/shop/server/grants";
import { looksLikeToken } from "@/lib/newsletter";

const loc = (raw: FormDataEntryValue | null) => (typeof raw === "string" && isLocale(raw) ? raw : routing.defaultLocale);

export interface SignupState {
  status: "idle" | "sent" | "error";
  /** Erreurs par champ : valeurs = clés de shop.signup.errors.*. */
  errors?: Record<string, string>;
  /** Erreur générale : clé de shop.signup.errors.*. */
  code?: string;
  email?: string;
}

/** Demande d'une ressource gratuite : e-mail + consentement explicite, puis e-mail de confirmation (double consentement). */
export async function signupAction(_prev: SignupState, formData: FormData): Promise<SignupState> {
  const email = String(formData.get("email") ?? "");
  // Robot : champ piège rempli, ou formulaire envoyé trop vite. Réponse neutre, rien n'est enregistré.
  if (String(formData.get("website") ?? "") !== "") return { status: "sent" };
  if (filledTooFast(Number(formData.get("startedAt")), Date.now())) return { status: "error", code: "generic", email };

  const r = await requestSignup(
    { email, slug: String(formData.get("slug") ?? ""), locale: loc(formData.get("locale")), consent: formData.get("consent") === "on" },
    { ipHash: await requestIpHash() },
  );
  if (r.ok) return { status: "sent" };
  if (r.code === "invalid") {
    const errors: Record<string, string> = {};
    for (const [path, msg] of Object.entries(r.errors)) errors[path.split(".").pop() ?? path] = msg;
    return { status: "error", errors, email };
  }
  return { status: "error", code: r.code, email };
}

/** Confirmation par clic : le droit de téléchargement est créé une seule fois, puis la page de téléchargement s'ouvre. */
export async function confirmSignupAction(formData: FormData) {
  const locale = loc(formData.get("locale"));
  const token = String(formData.get("t") ?? "");
  const r = await confirmSignup(token);
  if (!r.ok) redirect(`/${locale}/boutique/confirmer?e=${r.reason}`);
  redirect(`/${r.locale}/boutique/telechargement/${encodeURIComponent(r.grantId)}?t=${encodeURIComponent(r.token)}`);
}

/** Nouveau lien d'un achat : le couple identifiant + jeton est exigé, la base limite à trois renouvellements. */
export async function renewGrantAction(formData: FormData) {
  const locale = loc(formData.get("locale"));
  const grantId = String(formData.get("grantId") ?? "");
  const token = String(formData.get("t") ?? "");
  const back = (flash: string) => `/${locale}/boutique/telechargement/${encodeURIComponent(grantId)}?t=${encodeURIComponent(token)}&r=${flash}`;
  if (!z.uuid().safeParse(grantId).success || !looksLikeToken(token)) redirect(`/${locale}/boutique`);
  const grant = await findGrantByToken(grantId, token);
  if (!grant) redirect(`/${locale}/boutique`);
  if (grant.source !== "order") redirect(back("signup"));
  const r = await renewOrderGrant(grantId, "client:lien");
  redirect(back(r === "ok" ? "ok" : r === "limit" ? "limit" : "error"));
}
