import { z } from "zod";
import type { Currency } from "@/lib/commercial/money";
import type { ProviderId } from "./config";
import { verifyHmac } from "./signature";

/**
 * Interface commune des fournisseurs de paiement.
 *
 * AUCUNE intégration en ligne n'est supposée fonctionner : la disponibilité des fournisseurs depuis Madagascar
 * et les comptes marchands restent à vérifier par le propriétaire (voir docs/PAYMENTS.md). Les adaptateurs
 * `mvola_api`, `orange_money_web` et `card_international` sont des squelettes désactivés par défaut.
 */
export class ProviderNotConfiguredError extends Error {
  readonly code = "provider_not_configured";
  constructor(readonly provider: ProviderId) {
    super(`Fournisseur de paiement « ${provider} » non configuré : comptes marchands requis.`);
    this.name = "ProviderNotConfiguredError";
  }
}

export interface CheckoutInput {
  invoiceId: string;
  invoiceNumber: string;
  amountCents: number;
  currency: Currency;
  locale: string;
  returnUrl: string;
  payer: { name: string; email: string };
}

export type CheckoutResult =
  /** Paiement manuel : le client reçoit des instructions puis déclare sa transaction. */
  | { kind: "instructions"; reference: string }
  /** Paiement en ligne : redirection vers la page du fournisseur. */
  | { kind: "redirect"; url: string; providerRef: string };

export type PaymentStatus = "en_attente" | "en_verification" | "confirme" | "rejete" | "rembourse";

/** Événement de fournisseur normalisé : seul ce qui a passé la vérification de signature arrive ici. */
export interface WebhookEvent {
  eventId: string;
  providerRef: string;
  status: "confirme" | "rejete" | "en_attente";
  amountCents: number | null;
  currency: Currency | null;
}

export type WebhookVerification =
  | { ok: true; event: WebhookEvent }
  | { ok: false; reason: "bad_signature" | "bad_payload" | "no_secret" };

export interface PaymentProvider {
  readonly id: ProviderId;
  readonly kind: "manual" | "online";
  /** Faux pour un squelette : l'intégration réelle n'a pas été écrite ni testée avec un compte marchand. */
  readonly implemented: boolean;
  createCheckout(input: CheckoutInput): Promise<CheckoutResult>;
  /** `secret` : secret de signature du fournisseur (variable d'environnement), jamais lu ici. */
  verifyWebhook(rawBody: string, header: (name: string) => string | null, secret: string | undefined): WebhookVerification;
  /** Interroge le fournisseur ; null si le fournisseur ne sait pas répondre (paiement manuel). */
  getStatus(providerRef: string): Promise<PaymentStatus | null>;
}

/** Nom de la variable d'environnement qui porte le secret de signature d'un fournisseur en ligne. */
export function webhookSecretEnv(id: ProviderId): string {
  return `PAYMENT_WEBHOOK_SECRET_${id.toUpperCase()}`;
}

// ---------------------------------------------------------------------------
// Paiements manuels : opérationnels, validation humaine
// ---------------------------------------------------------------------------

function manual(id: "manual_mobile_money" | "bank_transfer"): PaymentProvider {
  return {
    id,
    kind: "manual",
    implemented: true,
    async createCheckout(input) {
      // La référence à rappeler est toujours le numéro de facture.
      return { kind: "instructions", reference: input.invoiceNumber };
    },
    // Pas de webhook : un humain valide.
    verifyWebhook: () => ({ ok: false, reason: "bad_signature" }),
    getStatus: async () => null,
  };
}

// ---------------------------------------------------------------------------
// Squelettes en ligne : désactivés, signature de rappel PROVISOIRE
// ---------------------------------------------------------------------------

/**
 * Format de rappel provisoire des squelettes : JSON signé en HMAC-SHA256 (en-tête `x-aflec-signature`).
 * Ce n'est PAS le format réel d'un fournisseur : chaque adaptateur devra le remplacer par le schéma
 * documenté par MVola, Orange Money ou le prestataire de cartes une fois le compte marchand ouvert.
 */
const genericEventSchema = z.object({
  event_id: z.string().min(1).max(120),
  provider_ref: z.string().min(3).max(80),
  status: z.enum(["confirme", "rejete", "en_attente"]),
  amount_cents: z.number().int().positive().optional(),
  currency: z.enum(["MGA", "EUR"]).optional(),
});

function verifyGeneric(rawBody: string, header: (name: string) => string | null, secret: string | undefined): WebhookVerification {
  if (!secret) return { ok: false, reason: "no_secret" };
  if (!verifyHmac(secret, rawBody, header("x-aflec-signature"))) return { ok: false, reason: "bad_signature" };
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return { ok: false, reason: "bad_payload" };
  }
  const r = genericEventSchema.safeParse(json);
  if (!r.success) return { ok: false, reason: "bad_payload" };
  return {
    ok: true,
    event: {
      eventId: r.data.event_id,
      providerRef: r.data.provider_ref.toUpperCase(),
      status: r.data.status,
      amountCents: r.data.amount_cents ?? null,
      currency: r.data.currency ?? null,
    },
  };
}

function skeleton(id: "mvola_api" | "orange_money_web" | "card_international"): PaymentProvider {
  return {
    id,
    kind: "online",
    implemented: false,
    async createCheckout() {
      throw new ProviderNotConfiguredError(id);
    },
    verifyWebhook: verifyGeneric,
    async getStatus() {
      throw new ProviderNotConfiguredError(id);
    },
  };
}

const registry: Record<ProviderId, PaymentProvider> = {
  manual_mobile_money: manual("manual_mobile_money"),
  bank_transfer: manual("bank_transfer"),
  mvola_api: skeleton("mvola_api"),
  orange_money_web: skeleton("orange_money_web"),
  card_international: skeleton("card_international"),
};

export function getProvider(id: ProviderId): PaymentProvider {
  return registry[id];
}
