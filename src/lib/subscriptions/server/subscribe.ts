import "server-only";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { hashToken } from "@/lib/newsletter";
import { getSettings } from "@/lib/settings";
import { ABO_TERMS_VERSION, subscribeSchema } from "../schemas";
import { getActivePlan } from "./data";
import { notifySubscriptionCreated } from "./notices";
import { subscriptionTokenFor } from "./tokens";

export const MAX_SUBSCRIPTIONS_PER_HOUR = 5;

export type SubscribeFailure =
  | { ok: false; code: "invalid"; errors: Record<string, string> }
  | { ok: false; code: "closed" | "plan" | "price_changed" | "already" | "rate" | "generic" };
export type SubscribeResult = { ok: true; token: string; number: string; created: boolean } | SubscribeFailure;

/**
 * Souscription en ligne. Le serveur ne croit ni le prix ni la formule du navigateur : la base les recalcule et
 * refuse un prix périmé. Fermée tant que `subscriptionEnabled` est faux. Idempotente par clé : une double
 * validation retrouve le même abonnement et le même lien de suivi.
 */
export async function submitSubscription(raw: unknown, ctx: { ipHash: string; expectedPriceCents: number }): Promise<SubscribeResult> {
  const settings = await getSettings();
  if (!settings.subscriptionEnabled) return { ok: false, code: "closed" };

  const parsed = subscribeSchema.safeParse(raw);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path.join("."))] = i.message;
    return { ok: false, code: "invalid", errors };
  }
  const input = parsed.data;
  const db = createAdminClient();

  const since = new Date(Date.now() - 3_600_000).toISOString();
  const { count } = await db
    .from("subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("accepted_ip_hash", ctx.ipHash)
    .gte("created_at", since);
  if ((count ?? 0) >= MAX_SUBSCRIPTIONS_PER_HOUR) return { ok: false, code: "rate" };

  const plan = await getActivePlan(input.planCode);
  if (!plan) return { ok: false, code: "plan" };

  try {
    const token = subscriptionTokenFor(input.idempotencyKey);
    const { data, error } = await db.rpc("subscribe", {
      p_client: { ...input.client } as unknown as Json,
      p_plan_code: plan.code,
      p_locale: input.locale,
      p_idempotency_key: input.idempotencyKey,
      p_token_hash: hashToken(token),
      p_terms_version: ABO_TERMS_VERSION,
      p_signer_name: input.signerName,
      p_ip_hash: ctx.ipHash,
      p_expected_price_cents: ctx.expectedPriceCents,
      p_trial_days: settings.subscriptionTrialDays,
    });
    if (error || !data) {
      const m = error?.message ?? "";
      if (m.includes("prix modifié")) return { ok: false, code: "price_changed" };
      if (m.includes("déjà en cours")) return { ok: false, code: "already" };
      if (m.includes("formule indisponible")) return { ok: false, code: "plan" };
      return { ok: false, code: "generic" };
    }
    const r = data as { created: boolean; subscription_id: string; number: string; invoice_id: string | null };
    if (r.created) after(() => notifySubscriptionCreated(r.subscription_id, r.invoice_id));
    return { ok: true, token, number: r.number, created: r.created };
  } catch {
    return { ok: false, code: "generic" };
  }
}
