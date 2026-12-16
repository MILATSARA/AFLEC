import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale, pageMetadata } from "@/lib/seo";
import { formatPrice } from "@/lib/format";
import { getSettings, type SiteSettings } from "@/lib/settings";
import { applyFilters, ITEM_TYPES, parseFilters, SORTS, type CatalogEntry } from "@/lib/shop/catalog";
import { loadCatalogEntries } from "@/lib/shop/server/catalog";
import { SECTORS } from "@/lib/commercial/order";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "shop" });
  return pageMetadata({ locale: asLocale(locale), path: "/boutique", title: t("metaTitle"), description: t("metaDescription") });
}

const field = "mt-1 block w-full rounded border border-line bg-white px-3 py-2";

type Translate = Awaited<ReturnType<typeof getTranslations<"shop">>>;
type CommonTranslate = Awaited<ReturnType<typeof getTranslations<"common">>>;

/** Prix affiché : toujours visible par défaut (showPrices), « Sur devis » seulement si l'administrateur le masque. */
function priceLabel(e: CatalogEntry, locale: string, settings: SiteSettings, t: Translate, c: CommonTranslate): string {
  if (e.type === "produit" && e.kind === "gratuit") return t("card.free");
  if (!settings.showPrices || e.priceMga === null) return c("onQuote");
  const price = formatPrice(e.priceMga, locale);
  if (e.type === "produit") return price;
  const per = e.billingInterval === "mois" || e.billingInterval === "trimestre" || e.billingInterval === "an" ? ` ${t(`card.per.${e.billingInterval}`)}` : "";
  return `${c("from")} ${price}${per}`;
}

export default async function ShopPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale } = await params;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  const filters = parseFilters(await searchParams);
  const [t, c, ts, settings, entries] = await Promise.all([
    getTranslations({ locale, namespace: "shop" }),
    getTranslations({ locale, namespace: "common" }),
    getTranslations({ locale, namespace: "sectors" }),
    getSettings(),
    loadCatalogEntries(locale),
  ]);
  const shown = applyFilters(entries, filters);
  const hasProducts = entries.some((e) => e.type === "produit");
  const filtered = !!(filters.type || filters.sector || filters.q);

  return (
    <div>
      <h1 className="text-4xl font-bold">{t("title")}</h1>
      <p className="mt-3 max-w-2xl text-lg text-muted">{t("intro")}</p>

      <form method="get" action={`/${locale}/boutique`} className="mt-8 rounded-lg border border-line bg-white p-4" aria-label={t("filters.legend")}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="q">{t("filters.search")}</label>
            <input id="q" name="q" type="search" defaultValue={filters.q} placeholder={t("filters.searchPlaceholder")} maxLength={80} className={field} />
          </div>
          <div>
            <label htmlFor="type">{t("filters.type")}</label>
            <select id="type" name="type" defaultValue={filters.type ?? ""} className={field}>
              <option value="">{t("filters.allTypes")}</option>
              {ITEM_TYPES.map((x) => (
                <option key={x} value={x}>{t(`typeFilters.${x}`)}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="secteur">{t("filters.sector")}</label>
            <select id="secteur" name="secteur" defaultValue={filters.sector ?? ""} className={field}>
              <option value="">{t("filters.allSectors")}</option>
              {SECTORS.map((x) => (
                <option key={x} value={x}>{ts(`${x}.name`)}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="tri">{t("filters.sort")}</label>
            <select id="tri" name="tri" defaultValue={filters.sort} className={field}>
              {SORTS.map((x) => (
                <option key={x} value={x}>{t(`sorts.${x}`)}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="submit" className="min-h-11 rounded bg-ink px-5 py-2 font-semibold text-paper">{t("filters.apply")}</button>
          {filtered || filters.sort !== "defaut" ? (
            <Link href={`/${locale}/boutique`} className="text-sm underline">{t("filters.reset")}</Link>
          ) : null}
        </div>
      </form>

      <p role="status" className="mt-6 text-sm text-muted">{t("results", { count: shown.length })}</p>

      {shown.length === 0 ? (
        <p className="mt-4 rounded border border-line bg-white p-4">{filters.type === "produit" && !hasProducts ? t("emptyProducts") : t("empty")}</p>
      ) : (
        <ul className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((e) => (
            <li key={`${e.type}-${e.slug}`} className="flex flex-col rounded-lg border border-line bg-white p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-teal">{t(`types.${e.type}`)}</p>
              <h2 className="mt-1 text-lg font-bold">{e.title}</h2>
              <p className="mt-2 flex-1 text-sm text-muted">{e.summary}</p>
              <p className="mt-4 text-sm font-semibold">{priceLabel(e, locale, settings, t, c)}</p>
              <p className="mt-1 text-xs text-muted">
                {e.type === "produit"
                  ? e.kind === "gratuit"
                    ? t("card.freeInstant")
                    : t("card.instant")
                  : e.deliveryDays
                    ? t("card.delay", { days: e.deliveryDays })
                    : null}
              </p>
              {e.type === "produit" && e.languages.length > 0 ? (
                <p className="mt-1 text-xs text-muted">
                  {t("card.languages", { list: e.languages.map((l) => t(`languageNames.${l as "fr" | "en" | "mg"}`)).join(", ") })}
                </p>
              ) : null}
              <p className="mt-4">
                <Link href={e.href} className="inline-block min-h-11 rounded bg-ink px-4 py-2 text-sm font-semibold text-paper hover:opacity-90">
                  {t("card.view")}
                  <span className="sr-only"> : {e.title}</span>
                </Link>
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
