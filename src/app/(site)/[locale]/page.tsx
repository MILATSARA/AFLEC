import { setRequestLocale } from "next-intl/server";
import { useTranslations } from "next-intl";
import { use } from "react";
import { Link } from "@/i18n/navigation";
import { offers } from "@/config/site";
import { OfferCard } from "@/components/OfferCard";
import { Logo } from "@/components/Logo";

export default function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations("home");
  const c = useTranslations("common");
  const steps = t.raw("steps") as { title: string; text: string }[];
  const commits = t.raw("commits") as string[];
  const domains = t.raw("domains") as string[];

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
            <OfferCard key={o.slug} offer={o} locale={locale} />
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
    </div>
  );
}
