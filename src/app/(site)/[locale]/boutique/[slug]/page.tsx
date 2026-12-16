import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale, pageMetadata } from "@/lib/seo";
import { formatEur, formatPrice } from "@/lib/format";
import { pickLabel } from "@/lib/i18n-server";
import { getSettings } from "@/lib/settings";
import { parseFiles, SLUG_PATTERN } from "@/lib/shop/products";
import { getPublicProduct } from "@/lib/shop/server/catalog";
import { LeadMagnetForm } from "@/components/LeadMagnetForm";
import { AddProductToCart } from "@/components/AddProductToCart";

export const revalidate = 60;

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!SLUG_PATTERN.test(slug)) return {};
  const product = await getPublicProduct(slug);
  if (!product) return {};
  return pageMetadata({
    locale: asLocale(locale),
    path: `/boutique/${product.slug}`,
    title: pickLabel(product.title, locale),
    description: pickLabel(product.description, locale).slice(0, 160),
  });
}

export default async function ProductPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale: rawLocale, slug } = await params;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  if (!SLUG_PATTERN.test(slug)) notFound();
  const product = await getPublicProduct(slug);
  if (!product) notFound();

  const [t, c, ts, settings] = await Promise.all([
    getTranslations({ locale, namespace: "shop" }),
    getTranslations({ locale, namespace: "common" }),
    getTranslations({ locale, namespace: "sectors" }),
    getSettings(),
  ]);
  const free = product.kind === "gratuit";
  const files = parseFiles(product.files);
  const description = pickLabel(product.description, locale)
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const eur = !free && settings.showEur && product.price_mga ? formatEur(product.price_mga, settings.eurRate, locale) : null;
  const langs = product.languages.map((l) => t(`languageNames.${l as "fr" | "en" | "mg"}`)).join(", ");
  const faq = ["delivery", "limit", "pay", "refund", "licence"] as const;

  return (
    <article className="max-w-2xl">
      <Link href={`/${locale}/boutique`} className="text-sm text-muted underline">{t("product.back")}</Link>
      <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-teal">{free ? t("product.free") : t("product.paid")}</p>
      <h1 className="mt-1 text-4xl font-bold">{pickLabel(product.title, locale)}</h1>
      {description.map((p) => (
        <p key={p} className="mt-3 text-lg text-muted">{p}</p>
      ))}

      <p className="mt-6 text-2xl font-bold">
        {free
          ? t("card.free")
          : settings.showPrices && product.price_mga
            ? `${formatPrice(product.price_mga, locale)}${eur ? ` (${c("approx", { amount: eur })})` : ""}`
            : c("onQuote")}
      </p>
      {!free ? <p className="mt-1 text-sm text-muted">{t("product.priceNote")}</p> : null}
      <p className="mt-3 rounded border border-line bg-white p-3 text-sm">{free ? t("card.freeInstant") : t("product.instant")}</p>

      <dl className="mt-6 grid gap-3 sm:grid-cols-2">
        <div>
          <dt className="text-sm font-semibold">{t("product.languages")}</dt>
          <dd className="text-muted">{langs}</dd>
        </div>
        <div>
          <dt className="text-sm font-semibold">{t("product.sectors")}</dt>
          <dd className="text-muted">
            {product.sectors.length > 0 ? product.sectors.map((s) => ts(`${s as "agriculture"}.name`)).join(", ") : t("card.allSectors")}
          </dd>
        </div>
      </dl>

      <h2 className="mt-8 text-xl font-bold">{t("product.includes")}</h2>
      <p className="mt-1 text-sm text-muted">{t("product.files", { count: files.length })}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {files.map((f) => (
          <li key={f.path}>{f.name}</li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-muted">{t("product.previewSoon")}</p>

      <div className="mt-8">
        {free ? (
          <LeadMagnetForm slug={product.slug} />
        ) : settings.orderingEnabled ? (
          <AddProductToCart slug={product.slug} locale={locale} />
        ) : (
          <div className="rounded border border-line bg-white p-4">
            <p>{t("product.closed")}</p>
            <p className="mt-3">
              <Link href={`/${locale}/contact`} className="inline-block min-h-11 rounded bg-ink px-5 py-3 font-semibold text-paper">
                {t("product.requestPrice")}
              </Link>
            </p>
          </div>
        )}
      </div>

      <section aria-labelledby="faq" className="mt-12">
        <h2 id="faq" className="text-xl font-bold">{t("faq.title")}</h2>
        <div className="mt-3 space-y-2">
          {faq
            .filter((k) => !(free && (k === "pay" || k === "refund")))
            .map((k) => (
              <details key={k} className="rounded border border-line bg-white p-3">
                <summary className="cursor-pointer font-semibold">{t(`faq.${k}Q`)}</summary>
                <p className="mt-2 text-sm text-muted">{t(`faq.${k}A`)}</p>
              </details>
            ))}
        </div>
      </section>
    </article>
  );
}
