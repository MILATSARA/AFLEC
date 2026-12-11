import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale } from "@/lib/seo";
import { formatDate } from "@/lib/format";
import { pickLabel } from "@/lib/i18n-server";
import { depositCents, formatMoney, lineTotal } from "@/lib/commercial/money";
import { effectiveQuoteStatus, type QuoteStatus } from "@/lib/commercial/quote";
import { findQuoteByToken, toCurrency } from "@/lib/commercial/server/data";
import { getSettings } from "@/lib/settings";
import { DELIVERY_MAX_DAYS } from "@/config/site";
import { SubmitButton } from "@/components/SubmitButton";
import { acceptQuoteAction, refuseQuoteAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function QuotePublicPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; token: string }>;
  searchParams: Promise<{ e?: string }>;
}) {
  const { locale: rawLocale, token } = await params;
  const { e } = await searchParams;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "quote" });

  const b = await findQuoteByToken(token);
  // Un brouillon n'a jamais été envoyé : il n'est pas accessible par lien.
  if (!b || b.quote.status === "brouillon") {
    return (
      <div className="max-w-xl">
        <h1 className="text-3xl font-bold">{t("invalidTitle")}</h1>
        <p role="alert" className="mt-4 rounded border border-ochre bg-white p-3">{t("invalid")}</p>
      </div>
    );
  }

  const currency = toCurrency(b.quote.currency);
  const status = effectiveQuoteStatus(b.quote.status as QuoteStatus, b.quote.valid_until);
  const percent = b.contract?.deposit_percent ?? (await getSettings()).depositPercent;
  const deposit = depositCents(b.quote.total_cents, percent);
  const notes = b.quote.notes && typeof b.quote.notes === "object" ? String((b.quote.notes as Record<string, unknown>).text ?? "") : "";
  const base = `/${locale}/devis/${encodeURIComponent(token)}`;

  const errorKey = e === "expired" || e === "closed" || e === "invalid" || e === "error" ? e : null;

  return (
    <div className="max-w-3xl">
      <h1 className="text-3xl font-bold">{t("title", { number: b.quote.number })}</h1>
      <p className="mt-2 text-muted">{t("for", { name: b.client.name })}</p>
      {b.quote.valid_until ? <p className="text-muted">{t("validUntil", { date: formatDate(b.quote.valid_until, locale) })}</p> : null}

      {errorKey ? (
        <p role="alert" className="mt-4 rounded border border-ochre bg-white p-3">
          {errorKey === "expired" ? t("expired") : errorKey === "closed" ? t("refused") : errorKey === "invalid" ? t("invalid") : t("error")}
        </p>
      ) : null}

      <div className="mt-6 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="py-2 pr-3">{t("lineHeader")}</th>
              <th scope="col" className="pr-3 text-right">{t("qty")}</th>
              <th scope="col" className="pr-3 text-right">{t("unit")}</th>
              <th scope="col" className="pr-3">{t("delay")}</th>
              <th scope="col" className="text-right">{t("total")}</th>
            </tr>
          </thead>
          <tbody>
            {b.items.map((i) => (
              <tr key={i.id} className="border-b border-line align-top">
                <td className="py-2 pr-3">{pickLabel(i.label, locale)}</td>
                <td className="pr-3 text-right">{String(i.qty)}</td>
                <td className="pr-3 text-right">{formatMoney(i.unit_price_cents, currency, locale)}</td>
                <td className="pr-3">{t("delayValue", { count: i.delivery_days })}</td>
                <td className="text-right">{formatMoney(lineTotal(Number(i.qty), i.unit_price_cents), currency, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-right text-xl font-bold">{t("total")} : {formatMoney(b.quote.total_cents, currency, locale)}</p>
      <p className="text-right text-muted">{t("deposit", { percent, amount: formatMoney(deposit, currency, locale) })}</p>
      <p className="mt-4 text-sm text-muted">{t("deliveryRule", { days: DELIVERY_MAX_DAYS })}</p>
      {notes ? (
        <section className="mt-4 rounded border border-line bg-white p-3">
          <h2 className="font-semibold">{t("notes")}</h2>
          <p className="mt-1 whitespace-pre-wrap text-sm">{notes}</p>
        </section>
      ) : null}

      <p className="mt-4">
        <a className="underline" href={`/api/documents/devis/${encodeURIComponent(token)}/devis`}>{t("downloadPdf")}</a>
      </p>

      {status === "envoye" ? (
        <div className="mt-8 space-y-6">
          <form action={acceptQuoteAction}>
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="locale" value={locale} />
            <SubmitButton>{t("accept")}</SubmitButton>
            <p className="mt-2 text-sm text-muted">{t("acceptHint")}</p>
          </form>
          <details className="rounded border border-line bg-white p-3">
            <summary className="min-h-11 cursor-pointer py-2 font-semibold">{t("refuse")}</summary>
            <form action={refuseQuoteAction} className="mt-3 space-y-3">
              <input type="hidden" name="token" value={token} />
              <input type="hidden" name="locale" value={locale} />
              <label htmlFor="reason">{t("refuseReason")}</label>
              <textarea id="reason" name="reason" rows={3} maxLength={1000} className="block w-full rounded border border-line px-3 py-2" />
              <SubmitButton className="rounded border border-ink px-5 py-3 font-semibold">{t("refuseConfirm")}</SubmitButton>
            </form>
          </details>
        </div>
      ) : null}

      {status === "accepte" ? (
        <div className="mt-8 rounded border border-grow bg-white p-4" role="status">
          <p>{b.quote.accepted_at ? t("accepted", { date: formatDate(b.quote.accepted_at, locale) }) : null}</p>
          <p className="mt-3">
            <Link className="font-semibold underline" href={`${base}/contrat`}>
              {b.contract?.status === "signe" ? t("signed") : t("goSign")}
            </Link>
          </p>
        </div>
      ) : null}
      {status === "refuse" ? <p role="status" className="mt-8 rounded border border-line bg-white p-4">{t("refused")}</p> : null}
      {status === "expire" ? <p role="status" className="mt-8 rounded border border-ochre bg-white p-4">{t("expired")}</p> : null}
    </div>
  );
}
