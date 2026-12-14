import { getTranslations } from "next-intl/server";
import { formatDate } from "@/lib/format";
import { formatMoney, type Currency } from "@/lib/commercial/money";
import { availableMethods, OPERATOR_LABELS } from "@/lib/payments/config";
import { loadPanel, type PayScope } from "@/lib/payments/server/panel";
import { DeclarePaymentForm } from "./DeclarePaymentForm";

/**
 * Règlement d'une facture : instructions (numéros et coordonnées saisis dans l'administration), formulaire de
 * déclaration, et état des paiements déjà déclarés. Rendu côté serveur : les coordonnées de paiement ne sont
 * jamais lisibles par l'API publique, seulement ici, pour un client qui a une facture à régler.
 */
export async function PaymentPanel({
  locale,
  scope,
  token = "",
  invoiceId,
}: {
  locale: string;
  scope: PayScope;
  token?: string;
  invoiceId: string;
}) {
  const t = await getTranslations({ locale, namespace: "payment" });
  const data = await loadPanel(invoiceId);
  if (!data || data.invoice.status === "annulee" || data.invoice.status === "brouillon") return null;
  const { invoice, payments, settings } = data;
  const currency = (invoice.currency === "EUR" ? "EUR" : "MGA") as Currency;
  const money = (cents: number) => formatMoney(cents, currency, locale);
  const methods = availableMethods(settings);
  const open = invoice.status === "emise" && data.remainingCents > 0;
  const pendingCents = payments.filter((p) => p.status === "en_verification").reduce((s, p) => s + p.amount_cents, 0);
  const defaultAmount = currency === "MGA" ? String(Math.round(Math.max(data.remainingCents - pendingCents, 0) / 100)) : (Math.max(data.remainingCents - pendingCents, 0) / 100).toFixed(2);
  const operators = [...new Set(settings.mobileMoney.map((a) => a.operator))];

  return (
    <section aria-labelledby={`pay-${invoice.id}`} className="mt-8 rounded border border-line bg-white p-4">
      <h2 id={`pay-${invoice.id}`} className="text-xl font-semibold">{t("title", { number: invoice.number })}</h2>
      <dl className="mt-3 grid max-w-sm grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <dt>{t("total")}</dt>
        <dd className="text-right">{money(invoice.total_cents)}</dd>
        <dt>{t("paid")}</dt>
        <dd className="text-right">{money(data.paidCents)}</dd>
        <dt className="font-semibold">{t("remaining")}</dt>
        <dd className="text-right font-semibold">{money(data.remainingCents)}</dd>
      </dl>
      {invoice.due_date ? <p className="mt-1 text-sm text-muted">{t("dueDate", { date: formatDate(invoice.due_date, locale) })}</p> : null}

      {invoice.status === "payee" || data.remainingCents <= 0 ? (
        <p role="status" className="mt-4 rounded border border-grow p-3">{t("settled")}</p>
      ) : null}

      {open ? (
        <>
          {methods.mobileMoney || methods.bank ? (
            <div className="mt-5 space-y-5">
              <h3 className="font-semibold">{t("howTo")}</h3>
              <p className="text-sm">{t("reference", { number: invoice.number })}</p>
              {methods.mobileMoney ? (
                <div>
                  <h4 className="font-semibold">{t("mobileMoney")}</h4>
                  <p className="text-sm text-muted">{t("mmIntro")}</p>
                  <ul className="mt-2 space-y-1">
                    {settings.mobileMoney.map((a) => (
                      <li key={`${a.operator}-${a.number}`}>
                        <strong>{OPERATOR_LABELS[a.operator]}</strong> : <span className="font-mono">{a.number}</span> ({t("holder")} : {a.holder})
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {methods.bank && settings.bank ? (
                <div>
                  <h4 className="font-semibold">{t("bank")}</h4>
                  <p className="text-sm text-muted">{t("bankIntro", { number: invoice.number })}</p>
                  <dl className="mt-2 grid max-w-md grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                    {settings.bank.bankName ? (<><dt>{t("bankName")}</dt><dd>{settings.bank.bankName}</dd></>) : null}
                    <dt>{t("accountHolder")}</dt><dd>{settings.bank.accountHolder}</dd>
                    {settings.bank.iban ? (<><dt>IBAN</dt><dd className="font-mono break-all">{settings.bank.iban}</dd></>) : null}
                    {settings.bank.bic ? (<><dt>BIC</dt><dd className="font-mono">{settings.bank.bic}</dd></>) : null}
                    {settings.bank.accountNumber ? (<><dt>{t("accountNumber")}</dt><dd className="font-mono break-all">{settings.bank.accountNumber}</dd></>) : null}
                  </dl>
                </div>
              ) : null}

              <div>
                <h3 className="text-lg font-semibold">{t("declareTitle")}</h3>
                <div className="mt-3 max-w-lg">
                  <DeclarePaymentForm
                    scope={scope}
                    token={token}
                    invoiceId={invoice.id}
                    currency={currency}
                    defaultAmount={defaultAmount}
                    mobileMoney={methods.mobileMoney}
                    bank={methods.bank}
                    operators={operators}
                  />
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-4 rounded border border-ochre p-3 text-sm">{t("noMethod")}</p>
          )}
        </>
      ) : null}

      {payments.length > 0 ? (
        <div className="mt-6">
          <h3 className="font-semibold">{t("statusTitle")}</h3>
          <ul className="mt-2 space-y-1 text-sm">
            {payments.map((p) => (
              <li key={p.id}>
                {formatDate(p.created_at, locale)} · {money(p.amount_cents)} · <span className="font-mono">{p.provider_ref}</span> ·{" "}
                <strong>{t(`status.${["en_attente", "en_verification", "confirme", "rejete", "rembourse"].includes(p.status) ? p.status : "en_attente"}`)}</strong>
                {p.status === "rejete" && p.admin_note ? ` (${p.admin_note})` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
