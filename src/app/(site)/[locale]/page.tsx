import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { offers } from "@/config/site";
import { getSettings } from "@/lib/settings";
import { asLocale, pageMetadata } from "@/lib/seo";
import { OfferCard } from "@/components/OfferCard";
import { Logo } from "@/components/Logo";

/** Les réglages (prix visibles, euro) viennent de la base : la page se régénère toutes les 5 minutes. */
export const revalidate = 300;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return pageMetadata({ locale: asLocale(locale), path: "" });
}

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [t, c, settings] = await Promise.all([
    getTranslations("home"),
    getTranslations("common"),
    getSettings(),
  ]);
  const steps = t.raw("steps") as { title: string; text: string }[];
  const commits = t.raw("commits") as string[];
  const domains = t.raw("domains") as string[];
  const more = [
    { href: "/methode", label: t("more.method") },
    { href: "/secteurs", label: t("more.sectors") },
    { href: "/faq", label: t("more.faq") },
  ] as const;

  return (
    <div className="space-y-16">
      <section>
        <Logo variant="horizontalClair" height={72} priority />
        <h1 className="mt-8 max-w-3xl text-4xl font-bold leading-tight sm:text-5xl">{t("title")}</h1>
        <p className="mt-4 max-w-2xl text-lg text-muted">{t("subtitle")}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a href="#catalogue" className="rounded bg-ink px-5 py-3 font-semibold text-paper">
            {c("order")}
          </a>
          <Link href="/contact" className="rounded border border-ink px-5 py-3 font-semibold">
            {c("custom")}
          </Link>
        </div>
      </section>

      <section id="catalogue" aria-labelledby="cat">
        <h2 id="cat" className="text-2xl font-bold">{t("catalogTitle")}</h2>
        <p className="mt-1 text-muted">{t("catalogIntro")}</p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {offers.map((o) => (
            <OfferCard key={o.slug} offer={o} locale={locale} settings={settings} />
          ))}
        </div>
        <p className="mt-3 text-xs text-muted">{c("priceNote")}</p>
      </section>

      <section aria-labelledby="how">
        <h2 id="how" className="text-2xl font-bold">{t("howTitle")}</h2>
        <ol className="mt-4 grid gap-4 sm:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.title} className="rounded-lg border border-line bg-white p-5">
              <span className="text-sm font-bold text-teal">{i + 1}</span>
              <h3 className="mt-1 font-bold">{s.title}</h3>
              <p className="mt-1 text-sm text-muted">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="commit">
        <h2 id="commit" className="text-2xl font-bold">{t("commitTitle")}</h2>
        <ul className="mt-4 list-disc space-y-1 pl-5 text-muted">
          {commits.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="dom">
        <h2 id="dom" className="text-2xl font-bold">{t("domainsTitle")}</h2>
        <ul className="mt-4 flex flex-wrap gap-2">
          {domains.map((d) => (
            <li key={d} className="rounded-full border border-line bg-white px-4 py-1 text-sm">{d}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="more">
        <h2 id="more" className="text-2xl font-bold">{t("moreTitle")}</h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-3">
          {more.map((m) => (
            <li key={m.href}>
              <Link
                href={m.href}
                className="block rounded-lg border border-line bg-white p-4 font-semibold underline-offset-2 hover:underline"
              >
                {m.label}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
