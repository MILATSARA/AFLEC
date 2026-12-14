"use client";

import { useActionState, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { declarePaymentAction, type PayState } from "@/app/(site)/[locale]/paiement/actions";
import { MOBILE_OPERATORS, OPERATOR_LABELS, type MobileOperator } from "@/lib/payments/config";

const initial: PayState = { status: "idle" };
const field = "mt-1 block w-full rounded border border-line bg-white px-3 py-2";
const KNOWN = new Set([
  "provider", "operator", "reference_short", "reference_long", "reference_chars", "note_long", "amount", "not_payable",
  "too_many", "duplicate_ref", "reference", "method_unavailable", "proof_empty", "proof_big", "proof_type", "invoice_not_found",
  "rate", "generic",
]);

export interface DeclarePaymentFormProps {
  scope: "devis" | "commande" | "abonnement" | "espace";
  token: string;
  invoiceId: string;
  currency: "MGA" | "EUR";
  /** Reste dû en unités principales (« 250000 » ou « 120.50 »), proposé dans le champ montant. */
  defaultAmount: string;
  mobileMoney: boolean;
  bank: boolean;
  operators: MobileOperator[];
}

/** Déclaration d'un paiement : le client indique la référence de sa transaction ; l'administrateur valide. */
export function DeclarePaymentForm(p: DeclarePaymentFormProps) {
  const t = useTranslations("payment");
  const locale = useLocale();
  const [state, action, pending] = useActionState(declarePaymentAction, initial);
  const [startedAt] = useState(() => Date.now());
  const v = state.values ?? {};
  const [provider, setProvider] = useState<string>(p.mobileMoney ? "manual_mobile_money" : "bank_transfer");
  const both = p.mobileMoney && p.bank;
  const msg = (key?: string) => (key ? t(`errors.${KNOWN.has(key) ? key : "generic"}`) : null);
  const err = (name: string) => msg(state.errors?.[name]);
  const general = msg(state.code);

  if (state.status === "ok") {
    return (
      <p role="status" className="rounded border border-grow bg-white p-4">
        {t("sent")}
        {state.proofSaved === false ? <span className="mt-2 block text-sm text-muted">{t("proofNotSaved")}</span> : null}
      </p>
    );
  }

  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="scope" value={p.scope} />
      <input type="hidden" name="token" value={p.token} />
      <input type="hidden" name="invoiceId" value={p.invoiceId} />
      <input type="hidden" name="startedAt" value={startedAt} />
      <div aria-hidden="true" className="absolute -left-[9999px]">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      {general ? <p role="alert" className="rounded border border-ochre bg-white p-3 text-sm">{general}</p> : null}

      {both ? (
        <fieldset>
          <legend className="font-semibold">{t("method")}</legend>
          <label className="mr-6 inline-flex min-h-11 items-center gap-2">
            <input type="radio" name="provider" value="manual_mobile_money" checked={provider === "manual_mobile_money"} onChange={() => setProvider("manual_mobile_money")} />
            {t("mobileMoney")}
          </label>
          <label className="inline-flex min-h-11 items-center gap-2">
            <input type="radio" name="provider" value="bank_transfer" checked={provider === "bank_transfer"} onChange={() => setProvider("bank_transfer")} />
            {t("bank")}
          </label>
        </fieldset>
      ) : (
        <input type="hidden" name="provider" value={provider} />
      )}

      {provider === "manual_mobile_money" ? (
        <div>
          <label htmlFor="operator">{t("operator")} *</label>
          {/* key : React 17+ remet un <select> non contrôlé à sa valeur initiale après l'action ; la clé le recrée avec la valeur saisie. */}
          <select key={v.operator ?? "none"} id="operator" name="operator" defaultValue={v.operator ?? ""} required className={field} aria-invalid={!!err("operator")}>
            <option value="" disabled>—</option>
            {MOBILE_OPERATORS.filter((o) => p.operators.includes(o)).map((o) => (
              <option key={o} value={o}>{OPERATOR_LABELS[o]}</option>
            ))}
          </select>
          {err("operator") ? <p className="mt-1 text-sm text-red-700">{err("operator")}</p> : null}
        </div>
      ) : null}

      <div>
        <label htmlFor="reference">{t("txRef")} *</label>
        <input id="reference" name="reference" defaultValue={v.reference} required maxLength={80} autoComplete="off" className={field} aria-invalid={!!err("reference")} aria-describedby="reference-hint" />
        <p id="reference-hint" className="mt-1 text-sm text-muted">{t("txRefHint")}</p>
        {err("reference") ? <p className="mt-1 text-sm text-red-700">{err("reference")}</p> : null}
      </div>

      <div>
        <label htmlFor="amount">{t("amount", { currency: p.currency === "MGA" ? "Ar" : "€" })} *</label>
        <input id="amount" name="amount" inputMode="decimal" defaultValue={v.amount ?? p.defaultAmount} required className={field} aria-invalid={!!err("amount")} />
        {err("amount") ? <p className="mt-1 text-sm text-red-700">{err("amount")}</p> : null}
      </div>

      <div>
        <label htmlFor="note">{t("note")}</label>
        <textarea id="note" name="note" rows={2} maxLength={1000} defaultValue={v.note} className={field} />
        {err("note") ? <p className="mt-1 text-sm text-red-700">{err("note")}</p> : null}
      </div>

      <div>
        <label htmlFor="proof">{t("proof")}</label>
        <input id="proof" name="proof" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className={field} aria-invalid={!!err("proof")} />
        {err("proof") ? <p className="mt-1 text-sm text-red-700">{err("proof")}</p> : null}
      </div>

      <button type="submit" disabled={pending} aria-disabled={pending} className="min-h-11 rounded bg-ink px-5 py-3 font-semibold text-paper disabled:opacity-60">
        {t("submit")}
      </button>
    </form>
  );
}
