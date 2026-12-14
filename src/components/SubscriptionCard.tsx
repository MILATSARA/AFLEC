import { getTranslations } from "next-intl/server";
import { formatDate } from "@/lib/format";
import { formatMoney, type Currency } from "@/lib/commercial/money";
import { DELIVERY_MAX_DAYS } from "@/config/site";
import { SubmitButton } from "@/components/SubmitButton";
import {
  cancelSubscriptionAction,
  changePlanAction,
  reactivateSubscriptionAction,
} from "@/app/(site)/[locale]/abonnement/actions";
import { formatPeriodLabel, pickText } from "@/lib/subscriptions/format";
import { addDaysToDate, invoiceIssueDate } from "@/lib/subscriptions/periods";
import { reportsAccessible } from "@/lib/subscriptions/machine";
import { intervalOf, statusOf, type PlanRow, type SubscriptionBundle } from "@/lib/subscriptions/server/data";

const FLASH = new Set(["cancel_requested", "cancelled", "reactivated", "plan_changed", "plan_same", "plan_pending", "plan_unavailable", "confirm", "error"]);
const OK_FLASH = new Set(["cancel_requested", "cancelled", "reactivated", "plan_changed", "plan_same"]);

/**
 * Abonnement : statut, période payée, prochaine échéance, factures, rapports, résiliation et changement de formule.
 * Rendu côté serveur. `scope="token"` : page de suivi ouverte par le lien personnel (paiement, résiliation) ;
 * `scope="espace"` : espace client connecté (en plus : rapports et changement de formule).
 */
export async function SubscriptionCard({
  bundle,
  locale,
  scope,
  token = "",
  flash,
  otherPlans = [],
}: {
  bundle: SubscriptionBundle;
  locale: string;
  scope: "token" | "espace";
  token?: string;
  flash?: string;
  otherPlans?: PlanRow[];
}) {
  const t = await getTranslations({ locale, namespace: "subscription" });
  const s = bundle.subscription;
  const status = statusOf(s.status);
  const currency = (s.currency === "EUR" ? "EUR" : "MGA") as Currency;
  const interval = intervalOf(bundle.plan.interval);
  const money = (cents: number) => formatMoney(cents, currency, locale);
  const open = bundle.invoices.find((i) => i.status === "emise") ?? null;
  const live = status !== "resiliee";
  const flashKey = flash && FLASH.has(flash) ? flash : null;
  const lastDay = (d: string) => addDaysToDate(d, -1);
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="scope" value={scope} />
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="subscriptionId" value={s.id} />
    </>
  );
  const invoiceHref = (id: string) => (scope === "token" ? `/api/documents/abonnement/${encodeURIComponent(token)}/${id}` : `/api/espace/documents/facture/${id}`);

  return (
    <article id="abonnement" aria-labelledby={`sub-${s.id}`} className="rounded border border-line bg-white p-4">
      <h2 id={`sub-${s.id}`} className="text-2xl font-semibold">{t("trackTitle", { number: s.number })}</h2>

      {flashKey ? (
        <p role={OK_FLASH.has(flashKey) ? "status" : "alert"} className={`mt-3 rounded border bg-white p-3 text-sm ${OK_FLASH.has(flashKey) ? "border-grow" : "border-ochre"}`}>
          {t(`flash.${flashKey}`)}
        </p>
      ) : null}

      <p className="mt-3 rounded border border-grow p-3" role="status">
        <strong>{t(`status.${status}`)}</strong>
        <br />
        <span className="text-sm">{t(`statusHelp.${status}`)}</span>
      </p>

      <dl className="mt-4 grid max-w-md grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <dt>{t("plan")}</dt>
        <dd className="text-right">{pickText(bundle.plan.name, locale)}</dd>
        <dt>{t("price")}</dt>
        <dd className="text-right">{t(`pricePer.${interval}`, { price: money(s.price_cents) })}</dd>
        {s.current_period_start && s.current_period_end ? (
          <>
            <dt>{t("currentPeriod")}</dt>
            <dd className="text-right">
              {status === "essai"
                ? t("trialUntil", { date: formatDate(lastDay(s.current_period_end), locale) })
                : t("periodRange", { from: formatDate(s.current_period_start, locale), to: formatDate(lastDay(s.current_period_end), locale) })}
            </dd>
          </>
        ) : null}
      </dl>
      {bundle.nextPlan ? <p className="mt-2 text-sm">{t("nextPlan", { plan: pickText(bundle.nextPlan.name, locale) })}</p> : null}

      {open ? (
        <p className="mt-4 rounded border border-ochre p-3 text-sm">
          {t("invoiceDue", { number: open.number, amount: money(open.total_cents), date: open.due_date ? formatDate(open.due_date, locale) : "" })}
          {scope === "espace" ? (
            <>
              {" "}
              <a className="font-semibold underline" href={`/${locale}/espace/factures/${open.id}`}>{t("payInvoice")}</a>
            </>
          ) : null}
        </p>
      ) : status === "active" && !s.cancel_at_period_end && s.current_period_end ? (
        <p className="mt-4 text-sm text-muted">{t("nextInvoiceOn", { date: formatDate(invoiceIssueDate(s.current_period_end), locale) })}</p>
      ) : null}

      {live && s.cancel_at_period_end && s.current_period_end ? (
        <div className="mt-4 rounded border border-ochre p-3 text-sm">
          <p>{t("cancelRequested", { date: formatDate(lastDay(s.current_period_end), locale) })}</p>
          <form action={reactivateSubscriptionAction} className="mt-2">
            {hidden}
            <SubmitButton className="rounded border border-ink px-5 py-3 font-semibold">{t("reactivate")}</SubmitButton>
          </form>
        </div>
      ) : null}

      {bundle.invoices.length > 0 ? (
        <section aria-labelledby={`inv-${s.id}`} className="mt-6">
          <h3 id={`inv-${s.id}`} className="text-lg font-semibold">{t("invoicesTitle")}</h3>
          <ul className="mt-2 space-y-1 text-sm">
            {bundle.invoices.map((i) => (
              <li key={i.id}>
                <a className="underline" href={invoiceHref(i.id)}>{t("downloadInvoice", { number: i.number })}</a>{" "}
                <span className="text-muted">· {money(i.total_cents)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {scope === "espace" ? (
        <section aria-labelledby={`rep-${s.id}`} className="mt-6">
          <h3 id={`rep-${s.id}`} className="text-lg font-semibold">{t("reportsTitle")}</h3>
          {!reportsAccessible(status) ? <p className="mt-2 text-sm">{t("reportsFrozen")}</p> : null}
          {reportsAccessible(status) && bundle.reports.length === 0 ? <p className="mt-2 text-sm text-muted">{t("noReports", { days: DELIVERY_MAX_DAYS })}</p> : null}
          {reportsAccessible(status) && bundle.reports.length > 0 ? (
            <ul className="mt-2 space-y-1 text-sm">
              {bundle.reports.map((r) => (
                <li key={r.id}>
                  <strong>{t("reportOf", { period: formatPeriodLabel(r.period, locale) })}</strong>{" "}
                  {r.delivered_at && r.file_path ? (
                    <>
                      <span className="text-muted">· {t("reportDelivered", { date: formatDate(r.delivered_at, locale) })} ·</span>{" "}
                      <a className="underline" href={`/api/espace/reports/${r.id}`}>{t("reportDownload")}</a>
                    </>
                  ) : (
                    <span className="text-muted">· {t("reportDue", { date: formatDate(r.due_at, locale) })}</span>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : (
        <p className="mt-6 text-sm">
          {t("loginForReports")} <a className="font-semibold underline" href={`/${locale}/espace`}>{t("goToSpace")}</a>
        </p>
      )}

      {scope === "espace" && live && status === "active" && !s.cancel_at_period_end && otherPlans.length > 0 ? (
        <details className="mt-6 rounded border border-line p-3">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">{t("changePlan")}</summary>
          <form action={changePlanAction} className="mt-2 space-y-2">
            {hidden}
            <p className="text-sm text-muted">{t("changePlanHelp")}</p>
            <label htmlFor={`plan-${s.id}`}>{t("changePlanChoose")}</label>
            <select id={`plan-${s.id}`} name="planCode" className="block w-full rounded border border-line bg-white px-3 py-2">
              {otherPlans.map((p) => (
                <option key={p.id} value={p.code}>
                  {pickText(p.name, locale)} — {t(`pricePer.${intervalOf(p.interval)}`, { price: formatMoney(p.price_mga * 100, "MGA", locale) })}
                </option>
              ))}
            </select>
            <SubmitButton className="rounded border border-ink px-5 py-3 font-semibold">{t("changePlanSubmit")}</SubmitButton>
          </form>
        </details>
      ) : null}

      {live && !s.cancel_at_period_end ? (
        <details className="mt-4 rounded border border-line p-3">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">{t("cancelAction")}</summary>
          <form action={cancelSubscriptionAction} className="mt-2 space-y-2">
            {hidden}
            <p className="text-sm text-muted">{t("cancelHelp")}</p>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" name="confirm" className="mt-1 h-5 w-5" />
              <span>{t("cancelConfirm")}</span>
            </label>
            <SubmitButton className="rounded border border-ink px-5 py-3 font-semibold">{t("cancelAction")}</SubmitButton>
          </form>
        </details>
      ) : null}
    </article>
  );
}
