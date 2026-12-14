import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { findOrderByToken, findQuoteByToken } from "@/lib/commercial/server/data";
import { findSubscriptionByToken } from "@/lib/subscriptions/server/data";
import { getClientSession } from "@/lib/portal/server/session";
import { getPaymentSettings } from "./settings";
import type { PaymentSettings } from "../config";

/** Par quel lien la personne arrive-t-elle : lien du devis, lien de la commande ou espace client connecté. */
export type PayScope = "devis" | "commande" | "abonnement" | "espace";
export const isPayScope = (v: unknown): v is PayScope =>
  v === "devis" || v === "commande" || v === "abonnement" || v === "espace";

/** Vrai seulement si la facture appartient bien au dossier ouvert par ce lien ou cette session. */
export async function authorizeInvoice(scope: PayScope, token: string, invoiceId: string): Promise<boolean> {
  if (scope === "devis") {
    const b = await findQuoteByToken(token);
    if (!b?.contract) return false;
    const { data } = await createAdminClient().from("invoices").select("id").eq("id", invoiceId).eq("contract_id", b.contract.id).maybeSingle();
    return !!data;
  }
  if (scope === "commande") {
    const b = await findOrderByToken(token);
    return !!b?.invoices.some((i) => i.id === invoiceId);
  }
  if (scope === "abonnement") {
    const b = await findSubscriptionByToken(token);
    return !!b?.invoices.some((i) => i.id === invoiceId && i.status === "emise");
  }
  const session = await getClientSession();
  if (!session) return false;
  // Lecture par la session du client : la RLS ne renvoie que ses propres factures.
  const { data } = await session.db.from("invoices").select("id").eq("id", invoiceId).maybeSingle();
  return !!data;
}

export interface PanelPayment {
  id: string;
  status: string;
  provider: string;
  provider_ref: string;
  amount_cents: number;
  created_at: string;
  admin_note: string | null;
}

export interface PanelData {
  invoice: { id: string; number: string; currency: string; total_cents: number; status: string; due_date: string | null };
  paidCents: number;
  remainingCents: number;
  payments: PanelPayment[];
  settings: PaymentSettings;
}

export async function loadPanel(invoiceId: string): Promise<PanelData | null> {
  const db = createAdminClient();
  const { data: invoice } = await db
    .from("invoices")
    .select("id,number,currency,total_cents,status,due_date")
    .eq("id", invoiceId)
    .maybeSingle();
  if (!invoice) return null;
  const { data: payments } = await db
    .from("payments")
    .select("id,status,provider,provider_ref,amount_cents,created_at,admin_note")
    .eq("invoice_id", invoiceId)
    .order("created_at", { ascending: false });
  const list = payments ?? [];
  const paidCents = list.filter((p) => p.status === "confirme").reduce((s, p) => s + p.amount_cents, 0);
  return {
    invoice,
    paidCents,
    remainingCents: Math.max(invoice.total_cents - paidCents, 0),
    payments: list,
    settings: await getPaymentSettings(),
  };
}
