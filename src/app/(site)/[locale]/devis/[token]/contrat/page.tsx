import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale } from "@/lib/seo";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/commercial/money";
import type { ContractBody } from "@/lib/commercial/contract";
import { TERMS_VERSION } from "@/lib/commercial/contract";
import { findQuoteByToken, toCurrency } from "@/lib/commercial/server/data";
import { SubmitButton } from "@/components/SubmitButton";
import { PaymentPanel } from "@/components/PaymentPanel";
import { createAdminClient } from "@/lib/supabase/admin";
import { signContractAction } from "../actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function ContractPage({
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
  const t = await getTranslations({ locale, namespace: "contractPage" });
  const tq = await getTranslations({ locale, namespace: "quote" });

  const b = await findQuoteByToken(token);
  if (!b || !b.contract || b.quote.status !== "accepte") {
    return (
      <div className="max-w-xl">
        <h1 className="text-3xl font-bold">{tq("invalidTitle")}</h1>
        <p role="alert" className="mt-4 rounded border border-ochre bg-white p-3">{b ? t("notAvailable") : tq("invalid")}</p>
        {b ? <p className="mt-3"><Link className="underline" href={`/${locale}/devis/${encodeURIComponent(token)}`}>{tq("title", { number: b.quote.number })}</Link></p> : null}
      </div>
    );
  }

  const c = b.contract;
  const body = c.body_snapshot as unknown as ContractBody;
  const currency = toCurrency(body.currency);
  const signed = c.status === "signe";
  const deposit = formatMoney(body.depositCents, currency, locale);
  const { data: inv } = signed
    ? await createAdminClient().from("invoices").select("id").eq("contract_id", c.id).eq("kind", "acompte").maybeSingle()
    : { data: null };
  const errorCode = e === "name" || e === "accept" || e === "rate" ? e : e ? "generic" : null;
  const tok = encodeURIComponent(token);

  return (
    <div className="max-w-3xl">
      <h1 className="text-3xl font-bold">{t("title", { reference: body.reference })}</h1>
      <p className="mt-2 text-muted">{t("intro")}</p>
      <p className="text-sm text-muted">{t("version", { version: body.version })}</p>
      {TERMS_VERSION.includes("TODO_CONTENU") ? (
        <p role="note" className="mt-3 rounded border border-ochre bg-white p-3 text-sm">{t("draftWarning")}</p>
      ) : null}

      <section aria-labelledby="lines" className="mt-6">
        <h2 id="lines" className="text-xl font-semibold">{t("lines")}</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {body.items.map((i, idx) => (
            <li key={idx}>
              {i.label} × {i.qty} · {formatMoney(i.lineCents, currency, locale)}
            </li>
          ))}
        </ul>
        <p className="mt-2 font-semibold">{t("total", { amount: formatMoney(body.totalCents, currency, locale) })}</p>
        <p>{t("depositLine", { percent: body.depositPercent, amount: deposit })}</p>
      </section>

      <section className="mt-6 space-y-4" aria-label={t("title", { reference: body.reference })}>
        {body.clauses.map((cl, idx) => (
          <article key={idx}>
            <h3 className="font-semibold">{cl.title}</h3>
            <p className="whitespace-pre-wrap text-sm">{cl.text}</p>
          </article>
        ))}
        <p className="rounded border border-line bg-white p-3 text-sm">{body.electronicNotice}</p>
      </section>

      <p className="mt-4">
        <a className="underline" href={`/api/documents/devis/${tok}/contrat`}>{t("downloadContract")}</a>
      </p>

      {signed ? (
        <>
        <section role="status" className="mt-8 rounded border border-grow bg-white p-4">
          <h2 className="text-xl font-semibold">{t("signedTitle")}</h2>
          <p className="mt-1">{t("signedText", { name: c.signer_name ?? "", date: c.signed_at ? formatDate(c.signed_at, locale) : "" })}</p>
          <p className="mt-3">{t("nextStep", { amount: deposit })}</p>
          {inv ? (
            <p className="mt-3">
              <a className="underline" href={`/api/documents/devis/${tok}/facture`}>{t("downloadInvoice")}</a>
            </p>
          ) : null}
        </section>
        {inv ? <PaymentPanel locale={locale} scope="devis" token={token} invoiceId={inv.id} /> : null}
        </>
      ) : (
        <form action={signContractAction} className="mt-8 space-y-4 rounded border border-line bg-white p-4">
          <input type="hidden" name="token" value={token} />
          <input type="hidden" name="locale" value={locale} />
          {errorCode ? (
            <p role="alert" className="rounded border border-ochre p-2 text-sm">{t(`errors.${errorCode}`)}</p>
          ) : null}
          <div>
            <label htmlFor="signerName" className="font-semibold">{t("signerName")}</label>
            <input
              id="signerName"
              name="signerName"
              autoComplete="name"
              required
              minLength={2}
              maxLength={120}
              defaultValue=""
              className="mt-1 block w-full rounded border border-line px-3 py-2"
            />
          </div>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" name="accept" required className="mt-1 h-5 w-5" />
            <span>{t("accept")}</span>
          </label>
          <SubmitButton pendingLabel={t("signing")}>{t("sign")}</SubmitButton>
        </form>
      )}
    </div>
  );
}
