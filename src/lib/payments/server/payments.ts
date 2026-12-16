import "server-only";
import { randomUUID } from "node:crypto";
import { site } from "@/config/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/commercial/money";
import type { ContractBody } from "@/lib/commercial/contract";
import { toCurrency, toLocale } from "@/lib/commercial/server/data";
import { notify, notifyAdmin } from "@/lib/notify";
import { depositReceivedMail } from "@/lib/resend/templates-commercial";
import { notifySubscriptionPaid } from "@/lib/subscriptions/server/notices";
import {
  paymentConfirmedMail,
  paymentRejectedMail,
  projectStartedMail,
} from "@/lib/resend/templates-portal";
import { availableMethods, type MobileOperator } from "../config";
import { checkProof, type ProofCheck } from "../proof";
import { getPaymentSettings } from "./settings";
import { deliverPaidProducts } from "@/lib/shop/server/delivery";

export const PROOF_BUCKET = "payment-proofs";

export type PaymentErrorCode =
  | "invoice_not_found"
  | "not_payable"
  | "amount"
  | "too_many"
  | "duplicate_ref"
  | "reference"
  | "method_unavailable"
  | "proof_empty"
  | "proof_big"
  | "proof_type"
  | "generic";

function mapError(e: { message: string; code?: string }): PaymentErrorCode {
  if (e.code === "23505") return "duplicate_ref";
  const m = e.message;
  if (m.includes("facture introuvable")) return "invoice_not_found";
  if (m.includes("non payable")) return "not_payable";
  if (m.includes("montant invalide")) return "amount";
  if (m.includes("trop de paiements")) return "too_many";
  if (m.includes("référence invalide")) return "reference";
  return "generic";
}

export type Result<T> = ({ ok: true } & T) | { ok: false; code: PaymentErrorCode };

export interface DeclareInput {
  invoiceId: string;
  provider: "manual_mobile_money" | "bank_transfer";
  operator?: MobileOperator;
  reference: string;
  amountCents: number;
  note?: string;
  /** Capture ou reçu facultatif (octets lus du formulaire). */
  proof?: Uint8Array | null;
  ipHash: string;
  actor: string;
}

/**
 * Enregistre la déclaration d'un paiement manuel : statut « en vérification ». La facture, le montant restant
 * et la référence sont contrôlés par la base ; le type de la pièce jointe l'est sur son contenu.
 */
export async function declarePayment(i: DeclareInput): Promise<Result<{ paymentId: string; proofSaved: boolean }>> {
  const methods = availableMethods(await getPaymentSettings());
  if (i.provider === "manual_mobile_money" ? !methods.mobileMoney : !methods.bank) {
    return { ok: false, code: "method_unavailable" };
  }
  let proof: Extract<ProofCheck, { ok: true }> | null = null;
  if (i.proof && i.proof.length > 0) {
    const c = checkProof(i.proof);
    if (!c.ok) return { ok: false, code: c.code };
    proof = c;
  }

  const db = createAdminClient();
  const { data: paymentId, error } = await db.rpc("declare_payment", {
    p_invoice_id: i.invoiceId,
    p_provider: i.provider,
    p_ref: i.reference,
    p_operator: (i.operator ?? null) as string,
    p_amount_cents: i.amountCents,
    p_note: (i.note ?? null) as string,
    p_ip_hash: i.ipHash,
    p_actor: i.actor,
  });
  if (error || !paymentId) return { ok: false, code: error ? mapError(error) : "generic" };

  let proofSaved = false;
  if (proof && i.proof) {
    const path = `${i.invoiceId}/${paymentId}-${randomUUID().slice(0, 8)}.${proof.kind.ext}`;
    const up = await db.storage.from(PROOF_BUCKET).upload(path, i.proof, { contentType: proof.kind.mime, upsert: false });
    if (!up.error) {
      await db.from("payments").update({ proof_path: path }).eq("id", paymentId);
      proofSaved = true;
    }
  }
  return { ok: true, paymentId, proofSaved };
}

/** URL signée de 60 secondes vers la preuve d'un paiement (administration seulement). */
export async function proofSignedUrl(paymentId: string): Promise<string | null> {
  const db = createAdminClient();
  const { data: p } = await db.from("payments").select("proof_path").eq("id", paymentId).maybeSingle();
  if (!p?.proof_path) return null;
  const { data } = await db.storage.from(PROOF_BUCKET).createSignedUrl(p.proof_path, 60);
  return data?.signedUrl ?? null;
}

export interface ConfirmOutcome {
  already: boolean;
  invoice_paid: boolean;
  deposit_started: boolean;
  paid_cents: number;
  total_cents: number;
  overpaid_cents: number;
}

export async function confirmPayment(
  paymentId: string,
  amountCents: number | null,
  actor: string,
): Promise<Result<{ outcome: ConfirmOutcome }>> {
  const { data, error } = await createAdminClient().rpc("confirm_payment", {
    p_payment_id: paymentId,
    p_amount_cents: amountCents as unknown as number,
    p_actor: actor,
  });
  if (error || !data) return { ok: false, code: "generic" };
  return { ok: true, outcome: data as unknown as ConfirmOutcome };
}

export async function rejectPayment(paymentId: string, reason: string, actor: string): Promise<Result<object>> {
  const { error } = await createAdminClient().rpc("reject_payment", { p_payment_id: paymentId, p_reason: reason, p_actor: actor });
  return error ? { ok: false, code: "generic" } : { ok: true };
}

/**
 * Encaissement saisi par l'administrateur (espèces, virement vérifié hors ligne) : il laisse la même trace
 * qu'un paiement déclaré (ligne `payments` de type « admin_entry »), pour qu'aucun encaissement n'échappe au journal.
 * Règle la totalité du reste dû de la facture.
 */
export async function recordAdminPayment(invoiceId: string, actor: string): Promise<Result<{ paymentId: string; outcome: ConfirmOutcome }>> {
  const db = createAdminClient();
  const { data: inv } = await db.from("invoices").select("number,total_cents,status").eq("id", invoiceId).maybeSingle();
  if (!inv) return { ok: false, code: "invoice_not_found" };
  if (inv.status === "payee") return { ok: false, code: "not_payable" };
  const { data: paid } = await db.from("payments").select("amount_cents").eq("invoice_id", invoiceId).eq("status", "confirme");
  const remaining = inv.total_cents - (paid ?? []).reduce((s, p) => s + p.amount_cents, 0);
  if (remaining < 1) return { ok: false, code: "amount" };
  const { data: paymentId, error } = await db.rpc("declare_payment", {
    p_invoice_id: invoiceId,
    p_provider: "admin_entry",
    p_ref: `ADMIN-${inv.number}-${randomUUID().slice(0, 4).toUpperCase()}`,
    p_operator: null as unknown as string,
    p_amount_cents: remaining,
    p_note: null as unknown as string,
    p_ip_hash: null as unknown as string,
    p_actor: actor,
  });
  if (error || !paymentId) return { ok: false, code: error ? mapError(error) : "generic" };
  const confirmed = await confirmPayment(paymentId, null, actor);
  if (!confirmed.ok) return confirmed;
  return { ok: true, paymentId, outcome: confirmed.outcome };
}

// ---------------------------------------------------------------------------
// Notifications (à appeler dans after() : elles ne bloquent jamais la réponse)
// ---------------------------------------------------------------------------

async function invoiceContext(invoiceId: string) {
  const { data: inv } = await createAdminClient()
    .from("invoices")
    .select(
      "id,number,kind,currency,total_cents,due_date,status, client:clients(name,email), contract:contracts(id,body_snapshot,lots:contract_lots(lot_no,delivery_days,due_at)), order:orders(locale), subscription:subscriptions(id,locale,current_period_end)",
    )
    .eq("id", invoiceId)
    .maybeSingle();
  if (!inv || !inv.client) return null;
  const body = (inv.contract?.body_snapshot ?? null) as unknown as ContractBody | null;
  const locale = toLocale(body?.locale ?? inv.order?.locale ?? inv.subscription?.locale);
  return { inv, client: inv.client, body, locale, space: `${site.url}/${locale}/espace` };
}

export async function afterPaymentDeclared(paymentId: string): Promise<void> {
  const db = createAdminClient();
  const { data: p } = await db.from("payments").select("provider,provider_ref,amount_cents,currency,invoice_id").eq("id", paymentId).maybeSingle();
  if (!p) return;
  const ctx = await invoiceContext(p.invoice_id);
  if (!ctx) return;
  await notifyAdmin({
    kind: "payment_declared",
    entityId: paymentId,
    subject: `Paiement à vérifier : facture ${ctx.inv.number}`,
    lines: [
      `${ctx.client.name} déclare un paiement de ${formatMoney(p.amount_cents, toCurrency(p.currency), "fr")} pour la facture ${ctx.inv.number}.`,
      `Moyen : ${p.provider} · référence de transaction : ${p.provider_ref}.`,
      "Vérifiez la réception sur le compte avant de valider.",
    ],
    path: "/admin/paiements",
  });
}

/** Après confirmation : reçu au client ; pour un acompte, démarrage du projet et dates d'échéance. */
export async function afterPaymentConfirmed(paymentId: string, actor: string): Promise<void> {
  const db = createAdminClient();
  const { data: p } = await db.from("payments").select("invoice_id,amount_cents,currency").eq("id", paymentId).maybeSingle();
  if (!p) return;
  const ctx = await invoiceContext(p.invoice_id);
  if (!ctx) return;
  const { inv, client, body, locale, space } = ctx;
  const currency = toCurrency(p.currency);

  const { data: paid } = await db.from("payments").select("amount_cents").eq("invoice_id", inv.id).eq("status", "confirme");
  const remaining = inv.total_cents - (paid ?? []).reduce((s, x) => s + x.amount_cents, 0);
  const settled = inv.status === "payee" || remaining <= 0;
  const reference = body?.reference ?? inv.number;

  // Produits numériques de la commande : livrés dès que la facture est soldée (idempotent, ne lève jamais).
  if (settled) await deliverPaidProducts(inv.id);

  if (inv.kind === "abonnement" && settled && inv.subscription) {
    // Abonnement : période accordée par la base ; le client reçoit la date de fin et, après un retard, la reprise.
    await notifySubscriptionPaid(inv.id);
  } else if (inv.kind === "acompte" && settled && inv.contract) {
    const lots = [...(inv.contract.lots ?? [])].sort((a, b) => a.lot_no - b.lot_no);
    const first = lots[0];
    if (first?.due_at) {
      await notify({
        kind: "deposit_received",
        entityId: inv.id,
        to: client.email,
        locale,
        mail: depositReceivedMail(locale, { name: client.name, reference, dueDate: formatDate(first.due_at, locale), url: space }),
      });
    }
    await notify({
      kind: "project_started",
      entityId: inv.contract.id,
      to: client.email,
      locale,
      mail: projectStartedMail(locale, {
        name: client.name,
        reference,
        lots: lots.map((l) => ({ no: l.lot_no, due: l.due_at ? formatDate(l.due_at, locale) : null, days: l.delivery_days })),
        url: space,
      }),
    });
  } else {
    await notify({
      kind: "payment_confirmed",
      entityId: paymentId,
      to: client.email,
      locale,
      mail: paymentConfirmedMail(locale, {
        name: client.name,
        number: inv.number,
        amount: formatMoney(p.amount_cents, currency, locale),
        remaining: settled ? null : formatMoney(remaining, currency, locale),
        url: space,
      }),
    });
  }
  if (actor.startsWith("webhook")) {
    await notifyAdmin({
      kind: "payment_auto_confirmed",
      entityId: paymentId,
      subject: `Paiement confirmé automatiquement : ${inv.number}`,
      lines: [`Le fournisseur a confirmé ${formatMoney(p.amount_cents, currency, "fr")} pour la facture ${inv.number}.`],
      path: "/admin/paiements",
    });
  }
}

export async function afterPaymentRejected(paymentId: string): Promise<void> {
  const db = createAdminClient();
  const { data: p } = await db.from("payments").select("invoice_id,admin_note").eq("id", paymentId).maybeSingle();
  if (!p) return;
  const ctx = await invoiceContext(p.invoice_id);
  if (!ctx) return;
  await notify({
    kind: "payment_rejected",
    entityId: paymentId,
    to: ctx.client.email,
    locale: ctx.locale,
    mail: paymentRejectedMail(ctx.locale, { name: ctx.client.name, number: ctx.inv.number, reason: p.admin_note, url: ctx.space }),
  });
}
