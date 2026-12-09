import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { sectors } from "@/config/site";
import { asLocale, pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "sectors" });
  return pageMetadata({ locale: asLocale(locale), path: "/secteurs", title: t("title"), description: t("intro") });
}

export default async function SectorsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("sectors");
  return (
    <div className="max-w-3xl">
      <h1 className="text-4xl font-bold">{t("title")}</h1>
      <p className="mt-3 text-lg text-muted">{t("intro")}</p>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2">
        {sectors.map((s) => (
          <li key={s} className="rounded-lg border border-line bg-white p-5">
            <h2 className="text-lg font-bold">{t(`${s}.name`)}</h2>
            <p className="mt-1 text-sm text-muted">{t(`${s}.text`)}</p>
          </li>
        ))}
      </ul>
      <Link href="/contact" className="mt-8 inline-block rounded bg-ink px-5 py-3 font-semibold text-paper">
        {t("cta")}
      </Link>
    </div>
  );
}
