import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { offers } from "@/config/site";
import { getSettings } from "@/lib/settings";
import { asLocale, pageMetadata } from "@/lib/seo";
import { OfferCard } from "@/components/OfferCard";

export const revalidate = 300;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "offers" });
  return pageMetadata({ locale: asLocale(locale), path: "/offres", title: t("title"), description: t("intro") });
}

export default async function OffersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [t, c, settings] = await Promise.all([getTranslations("offers"), getTranslations("common"), getSettings()]);
  return (
    <div>
      <h1 className="text-4xl font-bold">{t("title")}</h1>
      <p className="mt-2 text-muted">{t("intro")}</p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {offers.map((o) => (
          <OfferCard key={o.slug} offer={o} locale={locale} settings={settings} />
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">{c("priceNote")}</p>
    </div>
  );
}
