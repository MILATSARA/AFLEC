"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isLocale, routing } from "@/i18n/routing";
import { filledTooFast } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { requestIpHash } from "@/lib/commercial/server/request";
import { toCurrency } from "@/lib/commercial/server/data";
import { declarePaymentSchema, parseAmountInput } from "@/lib/payments/schemas";
import { PROOF_MAX_BYTES } from "@/lib/payments/proof";
import { declarePayment, afterPaymentDeclared } from "@/lib/payments/server/payments";
import { authorizeInvoice, isPayScope } from "@/lib/payments/server/panel";

export interface PayState {
  status: "idle" | "error" | "ok";
  /** Erreur générale : clé de payment.errors.*. */
  code?: string;
  /** Erreurs par champ : valeurs = clés de payment.errors.*. */
  errors?: Record<string, string>;
  /** Valeurs saisies, renvoyées pour que l'erreur ne vide jamais le formulaire. */
  values?: Record<string, string>;
  proofSaved?: boolean;
}

const MAX_PER_HOUR = 10;

/**
 * Déclaration d'un paiement manuel. Le serveur ne croit que ce qu'il vérifie : la facture doit appartenir au
 * dossier ouvert par le lien (ou à la session), le montant ne peut pas dépasser le reste dû, la pièce jointe est
 * reconnue sur son contenu. Rien n'est confirmé ici : l'administrateur valide après avoir vu l'argent arriver.
 */
export async function declarePaymentAction(_prev: PayState, formData: FormData): Promise<PayState> {
  const rawLocale = String(formData.get("locale") ?? "");
  const locale = isLocale(rawLocale) ? rawLocale : routing.defaultLocale;
  const text = (k: string) => String(formData.get(k) ?? "");
  const values = Object.fromEntries(["provider", "operator", "reference", "amount", "note"].map((k) => [k, text(k)]));

  if (text("website") !== "") return { status: "error", code: "generic" };
  if (filledTooFast(Number(formData.get("startedAt")), Date.now())) return { status: "error", code: "generic", values };

  const scope = text("scope");
  const invoiceId = text("invoiceId");
  if (!isPayScope(scope) || !z.uuid().safeParse(invoiceId).success) return { status: "error", code: "generic", values };
  if (!(await authorizeInvoice(scope, text("token"), invoiceId))) return { status: "error", code: "invoice_not_found", values };

  const parsed = declarePaymentSchema.safeParse({
    provider: text("provider"),
    operator: text("operator") || undefined,
    reference: text("reference"),
    note: text("note") || undefined,
  });
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) errors[String(issue.path[0] ?? "form")] ??= issue.message;
    return { status: "error", errors, values };
  }

  const db = createAdminClient();
  const { data: invoice } = await db.from("invoices").select("currency").eq("id", invoiceId).maybeSingle();
  if (!invoice) return { status: "error", code: "invoice_not_found", values };
  const amountCents = parseAmountInput(text("amount"), toCurrency(invoice.currency));
  if (amountCents === null) return { status: "error", errors: { amount: "amount" }, values };

  const file = formData.get("proof");
  let proof: Uint8Array | null = null;
  if (file instanceof File && file.size > 0) {
    if (file.size > PROOF_MAX_BYTES) return { status: "error", errors: { proof: "proof_big" }, values };
    proof = new Uint8Array(await file.arrayBuffer());
  }

  const ipHash = await requestIpHash();
  const since = new Date(Date.now() - 3_600_000).toISOString();
  const { count } = await db.from("payments").select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gt("created_at", since);
  if ((count ?? 0) >= MAX_PER_HOUR) return { status: "error", code: "rate", values };

  const result = await declarePayment({
    invoiceId,
    provider: parsed.data.provider,
    operator: parsed.data.operator,
    reference: parsed.data.reference,
    amountCents,
    note: parsed.data.note,
    proof,
    ipHash,
    actor: scope === "espace" ? "client:espace" : `client:${scope}`,
  });
  if (!result.ok) {
    if (result.code === "proof_big" || result.code === "proof_type" || result.code === "proof_empty") {
      return { status: "error", errors: { proof: result.code }, values };
    }
    if (result.code === "duplicate_ref" || result.code === "reference") return { status: "error", errors: { reference: result.code }, values };
    if (result.code === "amount") return { status: "error", errors: { amount: "amount" }, values };
    return { status: "error", code: result.code, values };
  }

  after(() => afterPaymentDeclared(result.paymentId));
  revalidatePath(`/${locale}/espace`);
  return { status: "ok", proofSaved: result.proofSaved };
}
