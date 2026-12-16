import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale } from "@/lib/seo";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/commercial/money";
import { depositCents } from "@/lib/commercial/money";
import { scheduleLots } from "@/lib/commercial/clock";
import { findOrderByToken } from "@/lib/commercial/server/data";
import { PaymentPanel } from "@/components/PaymentPanel";
import { pickLabel } from "@/lib/i18n-server";
import { grantPageUrl } from "@/lib/shop/products";
import { ensureOrderGrants } from "@/lib/shop/server/grants";
import { grantTokenFor } from "@/lib/shop/server/tokens";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const STATUS_KEYS = ["en_attente_paiement", "paye", "en_cours", "livre", "annule"] as const;

/** Suivi d'une commande par son lien personnel : statut, calendrier des lots, documents. */
export default async function OrderTrackingPage({ params }: { params: Promise<{ locale: string; token: string }> }) {
  const { locale: rawLocale, token } = await params;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  const [t, ts] = await Promise.all([getTranslations({ locale, namespace: "order" }), getTranslations({ locale, namespace: "shop.tracking" })]);

  const b = await findOrderByToken(token);
  if (!b) {
    return (
      <div className="max-w-xl">
        <h1 className="text-3xl font-bold">{t("metaTitle")}</h1>
        <p role="alert" className="mt-4 rounded border border-ochre bg-white p-3">{t("invalid")}</p>
      </div>
    );
  }

  const deposit = depositCents(b.order.total_cents, b.order.deposit_percent);
  const status = (STATUS_KEYS as readonly string[]).includes(b.order.status) ? b.order.status : "en_attente_paiement";
  const start = b.contract?.clock_start_at ? new Date(b.contract.clock_start_at) : null;
  const schedule = b.contract
    ? scheduleLots(
        b.contract.lots.map((l) => ({
          lotNo: l.lot_no,
          deliveryDays: l.delivery_days,
          deliveredAt: l.delivered_at ? new Date(l.delivered_at) : null,
        })),
        start,
      )
    : [];
  const tok = encodeURIComponent(token);
  // Facture à régler : l'acompte du contrat (qui porte aussi les produits numériques d'un panier mixte),
  // ou la facture « boutique » d'une commande de produits seuls.
  const acompteInvoice = b.invoices.find((i) => i.kind === "acompte") ?? b.invoices.find((i) => i.kind === "boutique");
  const digitalOnly = !b.contract && b.products.length > 0;
  const dueNow = acompteInvoice?.total_cents ?? deposit;
  // Produits numériques : les droits de téléchargement sont créés (ou retrouvés) dès que la commande est réglée.
  // Cette lecture répare aussi une livraison interrompue ; l'e-mail, lui, n'est jamais renvoyé deux fois.
  const grants = b.products.length > 0 ? await ensureOrderGrants(b.order.id) : [];

  return (
    <div className="max-w-3xl">
      <h1 className="text-3xl font-bold">{t("doneTitle", { number: b.order.number })}</h1>
      <p role="status" className="mt-3 rounded border border-grow bg-white p-3">
        <strong>{digitalOnly && status === "en_attente_paiement" ? ts("statusPending") : t(`status.${status}`)}</strong>
      </p>
      <p className="mt-3 text-muted">
        {digitalOnly ? ts("amountDue", { amount: formatMoney(dueNow, "MGA", locale) }) : t("doneText", { amount: formatMoney(dueNow, "MGA", locale) })}
      </p>
      <p className="mt-1 text-sm text-muted">{digitalOnly ? ts("bookmark") : t("doneBookmark")}</p>

      {schedule.length > 0 ? (
        <section aria-labelledby="lots" className="mt-8">
          <h2 id="lots" className="text-xl font-semibold">{t("lots")}</h2>
          <ol className="mt-2 space-y-1">
            {schedule.map((l) => (
              <li key={l.lotNo}>
                {l.deliveredAt
                  ? t("lotDelivered", { no: l.lotNo, date: formatDate(l.deliveredAt, locale) })
                  : l.dueAt
                    ? t("lotDue", { no: l.lotNo, date: formatDate(l.dueAt, locale) })
                    : t("lotWaiting", { no: l.lotNo })}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {b.products.length > 0 ? (
        <section aria-labelledby="digital" className="mt-8">
          <h2 id="digital" className="text-xl font-semibold">{ts("files")}</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {b.products.map((p) => (
              <li key={p.slug}>{pickLabel(p.title, locale)}</li>
            ))}
          </ul>
          {grants.length > 0 ? (
            <>
              <p role="status" className="mt-3 rounded border border-grow bg-white p-3 text-sm">{ts("ready")}</p>
              <ul className="mt-3 space-y-2">
                {grants.map((g) => (
                  <li key={g.id}>
                    <a className="underline" href={grantPageUrl("", locale, g.id, grantTokenFor(g.id))}>
                      {ts("open")} : {pickLabel(g.title, locale)}
                    </a>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-3 rounded border border-line bg-white p-3 text-sm">{ts("pending")}</p>
          )}
        </section>
      ) : null}

      {acompteInvoice ? <PaymentPanel locale={locale} scope="commande" token={token} invoiceId={acompteInvoice.id} /> : null}

      <ul className="mt-8 space-y-2">
        {b.contract ? <li><a className="underline" href={`/api/documents/commande/${tok}/contrat`}>{t("downloadContract")}</a></li> : null}
        {acompteInvoice ? <li><a className="underline" href={`/api/documents/commande/${tok}/facture`}>{digitalOnly ? ts("invoice") : t("downloadInvoice")}</a></li> : null}
      </ul>
    </div>
  );
}
