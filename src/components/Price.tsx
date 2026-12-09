import { useTranslations } from "next-intl";
import type { Offer } from "@/config/site";
import type { SiteSettings } from "@/lib/settings";
import { formatEur, formatPrice } from "@/lib/format";

/** Prix d'une offre selon les réglages : Ariary par défaut, euro en option, « sur devis » si masqué. */
export function Price({ offer, locale, settings }: { offer: Offer; locale: string; settings: SiteSettings }) {
  const t = useTranslations("common");
  if (!settings.showPrices) return <>{t("onQuote")}</>;
  const eur = settings.showEur ? formatEur(offer.priceMga, settings.eurRate, locale) : null;
  return (
    <>
      {t("from")} {formatPrice(offer.priceMga, locale)}
      {offer.monthly ? ` ${t("perMonth")}` : ""}
      {eur ? ` (${t("approx", { amount: eur })})` : ""}
    </>
  );
}
