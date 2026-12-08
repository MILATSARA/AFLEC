import { use } from "react";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getOffer, offers, site } from "@/config/site";
import { formatPrice } from "@/lib/format";
import { routing } from "@/i18n/routing";

export function generateStaticParams() {
  return routing.locales.flatMap((locale) => offers.map((o) => ({ locale, slug: o.slug })));
}

export default function OfferPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = use(params);
  setRequestLocale(locale);
  const offer = getOffer(slug);
  if (!offer) notFound();
  const t = useTranslations();
  const key = `offers.${offer.slug}` as const;
  const deliverables = t.raw(`${key}.deliverables`) as string[];

  return (
    <article className="max-w-2xl">
      <Link href="/offres" className="text-sm text-muted underline">
        {t("common.back")}
      </Link>
      <h1 className="mt-4 text-4xl font-bold">{t(`${key}.name`)}</h1>
      <p className="mt-3 text-lg text-muted">{t(`${key}.summary`)}</p>

      <p className="mt-6 text-2xl font-bold">
        {site.showPrices
          ? `${t("common.from")} ${formatPrice(offer.priceMga, locale)}${offer.monthly ? ` ${t("common.perMonth")}` : ""}`
          : t("common.onQuote")}
      </p>
      <p className="mt-1 text-sm text-muted">{t("common.priceNote")}</p>
      <p className="mt-3 rounded border border-line bg-white p-3 text-sm">
        {offer.byLots ? t("common.deliveryLots") : t("common.delivery")}
      </p>

      <h2 className="mt-8 text-xl font-bold">{t("common.deliverables")}</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {deliverables.map((d) => (
          <li key={d}>{d}</li>
        ))}
      </ul>

      <div className="mt-8 flex flex-wrap gap-3">
        {/* La commande en ligne arrive avec le panier (Prompt B). */}
        <span className="rounded bg-line px-5 py-3 font-semibold text-muted" aria-disabled="true">
          {t("common.orderSoon")}
        </span>
        <Link
          href={`/contact?service=${offer.leadService}`}
          className="rounded border border-ink px-5 py-3 font-semibold"
        >
          {t("common.custom")}
        </Link>
      </div>
    </article>
  );
}
