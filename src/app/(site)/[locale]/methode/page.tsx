import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { asLocale, pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "method" });
  return pageMetadata({ locale: asLocale(locale), path: "/methode", title: t("title"), description: t("intro") });
}

export default async function MethodPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("method");
  const steps = t.raw("steps") as { title: string; text: string }[];
  return (
    <div className="max-w-3xl">
      <h1 className="text-4xl font-bold">{t("title")}</h1>
      <p className="mt-3 text-lg text-muted">{t("intro")}</p>
      <ol className="mt-8 space-y-4">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-4 rounded-lg border border-line bg-white p-5">
            <span aria-hidden="true" className="font-display text-2xl font-bold text-teal">{i + 1}</span>
            <div>
              <h2 className="text-lg font-bold">{s.title}</h2>
              <p className="mt-1 text-muted">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <section className="mt-8 rounded-lg border border-line bg-white p-5" aria-labelledby="delay">
        <h2 id="delay" className="text-lg font-bold">{t("deliveryTitle")}</h2>
        <p className="mt-1 text-muted">{t("deliveryText")}</p>
      </section>
      <Link href="/offres" className="mt-8 inline-block rounded bg-ink px-5 py-3 font-semibold text-paper">
        {t("cta")}
      </Link>
    </div>
  );
}
