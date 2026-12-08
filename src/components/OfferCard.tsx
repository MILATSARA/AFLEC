import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { Offer } from "@/config/site";
import { site } from "@/config/site";
import { formatPrice } from "@/lib/format";

export function OfferCard({ offer, locale }: { offer: Offer; locale: string }) {
  const t = useTranslations();
  const key = `offers.${offer.slug}` as const;
  return (
    <article className="flex flex-col rounded-lg border border-line bg-white p-5">
      <h3 className="text-lg font-bold">{t(`${key}.name`)}</h3>
      <p className="mt-2 flex-1 text-sm text-muted">{t(`${key}.summary`)}</p>
      <p className="mt-4 text-sm font-semibold">
        {site.showPrices
          ? `${t("common.from")} ${formatPrice(offer.priceMga, locale)}${offer.monthly ? ` ${t("common.perMonth")}` : ""}`
          : t("common.onQuote")}
      </p>
      <p className="mt-1 text-xs text-muted">{offer.byLots ? t("common.deliveryLots") : t("common.delivery")}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link
          href={`/offres/${offer.slug}`}
          className="rounded bg-ink px-4 py-2 text-sm font-semibold text-paper hover:opacity-90"
        >
          {offer.orderable ? t("common.order") : t("offers.title")}
        </Link>
      </div>
    </article>
  );
}
