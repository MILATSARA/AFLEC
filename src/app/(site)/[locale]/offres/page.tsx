import { use } from "react";
import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { offers } from "@/config/site";
import { OfferCard } from "@/components/OfferCard";

export default function OffersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations("offers");
  return (
    <div>
      <h1 className="text-4xl font-bold">{t("title")}</h1>
      <p className="mt-2 text-muted">{t("intro")}</p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {offers.map((o) => (
          <OfferCard key={o.slug} offer={o} locale={locale} />
        ))}
      </div>
    </div>
  );
}
