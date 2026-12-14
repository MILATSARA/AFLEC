"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isLocale, routing, type Locale } from "@/i18n/routing";
import { filledTooFast } from "@/lib/rate-limit";
import { requestIpHash } from "@/lib/commercial/server/request";
import { getClientSession } from "@/lib/portal/server/session";
import { submitSubscription } from "@/lib/subscriptions/server/subscribe";
import { findSubscriptionByToken } from "@/lib/subscriptions/server/data";
import { cancelSubscription, changePlan, reactivateSubscription } from "@/lib/subscriptions/server/manage";

export interface SubscribeState {
  status: "idle" | "error";
  /** Erreurs par champ : valeurs = clés de subscription.errors.*. */
  errors?: Record<string, string>;
  /** Erreur générale : clé de subscription.errors.*. */
  code?: string;
  /** Valeurs saisies, renvoyées pour que l'erreur ne vide jamais le formulaire. */
  values?: Record<string, string>;
  acceptTerms?: boolean;
}

const loc = (raw: FormDataEntryValue | null): Locale => (typeof raw === "string" && isLocale(raw) ? raw : routing.defaultLocale);

/** Souscription : le serveur recalcule le prix et compare avec celui affiché ; la base refuse un prix périmé. */
export async function subscribeAction(_prev: SubscribeState, formData: FormData): Promise<SubscribeState> {
  const locale = loc(formData.get("locale"));
  if (String(formData.get("website") ?? "") !== "") return { status: "error", code: "generic" };
  if (filledTooFast(Number(formData.get("startedAt")), Date.now())) return { status: "error", code: "generic" };

  const text = (k: string) => String(formData.get(k) ?? "");
  const fields = ["name", "email", "phone", "country", "organisation", "signerName"];
  const values = Object.fromEntries(fields.map((k) => [k, text(k)]));
  const acceptTerms = formData.get("acceptTerms") === "on";
  const result = await submitSubscription(
    {
      client: { name: text("name"), email: text("email"), phone: text("phone"), country: text("country"), organisation: text("organisation") },
      planCode: text("planCode"),
      locale,
      idempotencyKey: text("idempotencyKey"),
      acceptTerms,
      signerName: text("signerName"),
    },
    { ipHash: await requestIpHash(), expectedPriceCents: Number(formData.get("expectedPrice")) },
  );

  if (result.ok) redirect(`/${locale}/abonnement/suivi/${encodeURIComponent(result.token)}`);
  if (result.code === "invalid") {
    const errors: Record<string, string> = {};
    for (const [path, msg] of Object.entries(result.errors)) errors[path.split(".").pop() ?? path] = msg;
    return { status: "error", errors, values, acceptTerms };
  }
  return { status: "error", code: result.code, values, acceptTerms };
}

// ---------------------------------------------------------------------------
// Gestion d'un abonnement : par le lien personnel de suivi, ou depuis l'espace client connecté
// ---------------------------------------------------------------------------

type Scope = "token" | "espace";
interface Authorized {
  id: string;
  actor: string;
}

/** Vrai seulement si l'abonnement appartient au dossier ouvert par ce lien, ou à la session connectée (RLS). */
async function authorize(scope: string, token: string, id: string): Promise<Authorized | null> {
  if (!z.uuid().safeParse(id).success) return null;
  if (scope === "token") {
    const b = await findSubscriptionByToken(token);
    return b && b.subscription.id === id ? { id, actor: `client:${b.client.email}` } : null;
  }
  if (scope === "espace") {
    const session = await getClientSession();
    if (!session) return null;
    const { data } = await session.db.from("subscriptions").select("id").eq("id", id).maybeSingle();
    return data ? { id, actor: `client:${session.client.email}` } : null;
  }
  return null;
}

function back(locale: Locale, scope: Scope, token: string, flag: string): never {
  revalidatePath(`/${locale}/espace`);
  if (scope === "token") redirect(`/${locale}/abonnement/suivi/${encodeURIComponent(token)}?sub=${flag}`);
  redirect(`/${locale}/espace?sub=${flag}#abonnement`);
}

function read(formData: FormData) {
  const rawScope = String(formData.get("scope") ?? "");
  const scope: Scope = rawScope === "token" ? "token" : "espace";
  return {
    locale: loc(formData.get("locale")),
    scope,
    token: String(formData.get("token") ?? ""),
    id: String(formData.get("subscriptionId") ?? ""),
  };
}

export async function cancelSubscriptionAction(formData: FormData) {
  const { locale, scope, token, id } = read(formData);
  const who = await authorize(scope, token, id);
  if (!who) redirect(scope === "token" ? `/${locale}/abonnement` : `/${locale}/espace/connexion`);
  if (formData.get("confirm") !== "on") back(locale, scope, token, "confirm");
  const r = await cancelSubscription(who.id, who.actor);
  if (!r.ok) back(locale, scope, token, "error");
  back(locale, scope, token, r.immediate ? "cancelled" : "cancel_requested");
}

export async function reactivateSubscriptionAction(formData: FormData) {
  const { locale, scope, token, id } = read(formData);
  const who = await authorize(scope, token, id);
  if (!who) redirect(scope === "token" ? `/${locale}/abonnement` : `/${locale}/espace/connexion`);
  const ok = await reactivateSubscription(who.id, who.actor);
  back(locale, scope, token, ok ? "reactivated" : "error");
}

export async function changePlanAction(formData: FormData) {
  const { locale, scope, token, id } = read(formData);
  const who = await authorize(scope, token, id);
  if (!who) redirect(scope === "token" ? `/${locale}/abonnement` : `/${locale}/espace/connexion`);
  const code = z.string().regex(/^[a-z0-9-]{2,40}$/).safeParse(formData.get("planCode"));
  if (!code.success) back(locale, scope, token, "error");
  const r = await changePlan(who.id, code.data, who.actor);
  if (!r.ok) back(locale, scope, token, r.code === "pending" ? "plan_pending" : r.code === "unavailable" ? "plan_unavailable" : "error");
  back(locale, scope, token, r.changed ? "plan_changed" : "plan_same");
}
