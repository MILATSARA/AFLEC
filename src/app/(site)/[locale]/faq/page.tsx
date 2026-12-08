import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { asLocale, pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "faq" });
  return pageMetadata({ locale: asLocale(locale), path: "/faq", title: t("title"), description: t("intro") });
}

export default async function FaqPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("faq");
  const items = t.raw("items") as { q: string; a: string }[];

  // Données structurées FAQPage : uniquement les questions réellement affichées.
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((i) => ({
      "@type": "Question",
      name: i.q,
      acceptedAnswer: { "@type": "Answer", text: i.a },
    })),
  };

  return (
    <div className="max-w-3xl">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <h1 className="text-4xl font-bold">{t("title")}</h1>
      <p className="mt-3 text-muted">{t("intro")}</p>
      <div className="mt-8 space-y-3">
        {items.map((i) => (
          <details key={i.q} className="group rounded-lg border border-line bg-white p-4">
            <summary className="cursor-pointer font-semibold">{i.q}</summary>
            <p className="mt-2 text-muted">{i.a}</p>
          </details>
        ))}
      </div>
      <section className="mt-10" aria-labelledby="more">
        <h2 id="more" className="text-xl font-bold">{t("moreTitle")}</h2>
        <p className="mt-1 text-muted">
          <Link href="/contact" className="underline">{t("more")}</Link>
        </p>
      </section>
    </div>
  );
}
