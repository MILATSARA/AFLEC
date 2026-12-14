import "server-only";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { isProviderId, type ProviderId } from "../config";
import { webhookSecretEnv } from "../provider";
import { processWebhook, type PaymentRef, type WebhookOutcome, type WebhookResult, type WebhookStore } from "../webhook";
import { getPaymentSettings } from "./settings";
import { afterPaymentConfirmed, afterPaymentRejected } from "./payments";

const ACTOR = (p: ProviderId) => `webhook:${p}`;

function dbStore(): WebhookStore {
  const db = createAdminClient();
  return {
    async recordEvent(provider, eventId, payload) {
      const { error } = await db
        .from("webhook_events")
        .insert({ provider, event_id: eventId, payload: payload as NonNullable<Json> });
      if (!error) return "new";
      if (error.code !== "23505") throw new Error("journal des événements indisponible");
      const { data } = await db.from("webhook_events").select("outcome").eq("provider", provider).eq("event_id", eventId).maybeSingle();
      return data && (data.outcome === "received" || data.outcome === "failed") ? "new" : "duplicate";
    },
    async findPayment(provider, providerRef): Promise<PaymentRef | null> {
      const { data } = await db
        .from("payments")
        .select("id,status,amount_cents,currency")
        .eq("provider", provider)
        .eq("provider_ref", providerRef)
        .neq("status", "rejete")
        .maybeSingle();
      return data ? { ...data, status: data.status as PaymentRef["status"] } : null;
    },
    async flagForReview(paymentId) {
      await db.from("payments").update({ status: "en_verification" }).eq("id", paymentId).eq("status", "en_attente");
    },
    async confirm(paymentId) {
      const { error } = await db.rpc("confirm_payment", { p_payment_id: paymentId, p_amount_cents: null as unknown as number, p_actor: "webhook" });
      if (error) throw new Error(error.message);
    },
    async reject(paymentId) {
      const { error } = await db.rpc("reject_payment", { p_payment_id: paymentId, p_reason: "rejeté par le fournisseur", p_actor: "webhook" });
      if (error) throw new Error(error.message);
    },
    async setOutcome(provider, eventId, outcome: WebhookOutcome) {
      await db.from("webhook_events").update({ outcome }).eq("provider", provider).eq("event_id", eventId);
    },
  };
}

/** Point d'entrée des rappels de fournisseur : la route HTTP ne fait que lire le corps brut et appeler ceci. */
export async function handleWebhook(
  provider: string,
  rawBody: string,
  header: (name: string) => string | null,
): Promise<WebhookResult> {
  const settings = await getPaymentSettings();
  const secret = isProviderId(provider) ? process.env[webhookSecretEnv(provider)] : undefined;
  const result = await processWebhook(dbStore(), settings.providers, provider, rawBody, header, secret);
  if (result.changed) {
    const { paymentId, to } = result.changed;
    after(() => (to === "confirme" ? afterPaymentConfirmed(paymentId, ACTOR(provider as ProviderId)) : afterPaymentRejected(paymentId)));
  }
  return result;
}
