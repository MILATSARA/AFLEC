import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getOffer, offers } from "@/config/site";
import { routing } from "@/i18n/routing";
import { getSettings } from "@/lib/settings";
import { asLocale, pageMetadata } from "@/lib/seo";
import { Price } from "@/components/Price";
import { AddToCart } from "@/components/AddToCart";

export const revalidate = 300;

export function generateStaticParams() {
  return routing.locales.flatMap((locale) => offers.map((o) => ({ locale, slug: o.slug })));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  const offer = getOffer(slug);
  if (!offer) return {};
  const t = await getTranslations({ locale, namespace: "offers" });
  return pageMetadata({
    locale: asLocale(locale),
    path: `/offres/${offer.slug}`,
    title: t(`${offer.slug}.name`),
    description: t(`${offer.slug}.summary`),
  });
}

export default async function OfferPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const offer = getOffer(slug);
  if (!offer) notFound();
  const [t, settings] = await Promise.all([getTranslations(), getSettings()]);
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
        <Price offer={offer} locale={locale} settings={settings} />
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
        {offer.orderable ? (
          settings.orderingEnabled ? (
            <AddToCart code={offer.slug} locale={locale} />
          ) : (
            <span className="rounded bg-line px-5 py-3 font-semibold text-muted" aria-disabled="true">
              {t("common.orderSoon")}
            </span>
          )
        ) : null}
        {offer.slug === "abonnement" ? (
          <Link href="/abonnement" className="rounded bg-ink px-5 py-3 font-semibold text-paper">
            {t("subscription.discover")}
          </Link>
        ) : null}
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
