import { isProviderId, type ProviderFlags, type ProviderId } from "./config";
import { getProvider, type PaymentStatus } from "./provider";

export interface PaymentRef {
  id: string;
  status: PaymentStatus;
  amount_cents: number;
  currency: string;
}

export type WebhookOutcome = "received" | "applied" | "ignored" | "unmatched" | "mismatch" | "failed";

/** Accès aux données, injecté : la logique du webhook se teste sans base. */
export interface WebhookStore {
  /**
   * Enregistre l'événement ; « duplicate » s'il a déjà été traité (idempotence sur provider + event_id).
   * Un événement resté « received » ou « failed » est rejoué : confirmer deux fois est sans effet.
   */
  recordEvent(provider: ProviderId, eventId: string, payload: unknown): Promise<"new" | "duplicate">;
  findPayment(provider: ProviderId, providerRef: string): Promise<PaymentRef | null>;
  /** Montant ou devise différents de ceux attendus : un humain tranche. */
  flagForReview(paymentId: string): Promise<void>;
  confirm(paymentId: string): Promise<void>;
  reject(paymentId: string): Promise<void>;
  setOutcome(provider: ProviderId, eventId: string, outcome: WebhookOutcome): Promise<void>;
}

export interface WebhookResult {
  status: number;
  body: Record<string, unknown>;
  /** Paiement dont le statut vient de changer (pour les notifications). */
  changed?: { paymentId: string; to: "confirme" | "rejete" };
}

/**
 * Traite un rappel de fournisseur. Jamais de confiance dans le client : la signature est vérifiée sur le corps
 * brut AVANT toute lecture ; le montant attendu vient de la base, pas du message ; un même `event_id` n'est
 * appliqué qu'une fois. Un fournisseur absent, manuel ou désactivé répond 404 comme si la route n'existait pas.
 */
export async function processWebhook(
  store: WebhookStore,
  flags: ProviderFlags,
  providerParam: string,
  rawBody: string,
  header: (name: string) => string | null,
  secret: string | undefined,
): Promise<WebhookResult> {
  if (!isProviderId(providerParam)) return { status: 404, body: { error: "not_found" } };
  const provider = getProvider(providerParam);
  if (provider.kind !== "online" || !flags[provider.id]) return { status: 404, body: { error: "not_found" } };

  const v = provider.verifyWebhook(rawBody, header, secret);
  if (!v.ok) {
    if (v.reason === "no_secret") return { status: 503, body: { error: "not_configured" } };
    if (v.reason === "bad_payload") return { status: 400, body: { error: "bad_payload" } };
    return { status: 401, body: { error: "bad_signature" } };
  }
  const { event } = v;

  if ((await store.recordEvent(provider.id, event.eventId, event)) === "duplicate") {
    return { status: 200, body: { duplicate: true } };
  }

  const payment = await store.findPayment(provider.id, event.providerRef);
  if (!payment) {
    await store.setOutcome(provider.id, event.eventId, "unmatched");
    return { status: 202, body: { outcome: "unmatched" } };
  }

  if (
    (event.amountCents !== null && event.amountCents !== payment.amount_cents) ||
    (event.currency !== null && event.currency !== payment.currency)
  ) {
    await store.flagForReview(payment.id);
    await store.setOutcome(provider.id, event.eventId, "mismatch");
    return { status: 202, body: { outcome: "mismatch" } };
  }

  try {
    if (event.status === "confirme") {
      await store.confirm(payment.id);
      await store.setOutcome(provider.id, event.eventId, "applied");
      return { status: 200, body: { outcome: "applied" }, changed: { paymentId: payment.id, to: "confirme" } };
    }
    if (event.status === "rejete") {
      await store.reject(payment.id);
      await store.setOutcome(provider.id, event.eventId, "applied");
      return { status: 200, body: { outcome: "applied" }, changed: { paymentId: payment.id, to: "rejete" } };
    }
    await store.setOutcome(provider.id, event.eventId, "ignored");
    return { status: 200, body: { outcome: "ignored" } };
  } catch {
    await store.setOutcome(provider.id, event.eventId, "failed");
    // 500 : le fournisseur réessaiera ; l'événement déjà enregistré est alors rejoué par le même chemin.
    return { status: 500, body: { error: "failed" } };
  }
}
