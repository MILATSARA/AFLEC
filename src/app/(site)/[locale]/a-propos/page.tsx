import { use } from "react";
import { useTranslations } from "next-intl";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale, pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "about" });
  return pageMetadata({ locale: asLocale(locale), path: "/a-propos", title: t("title"), description: t("method") });
}

export default function AboutPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations("about");
  const values = t.raw("values") as string[];
  return (
    <div className="max-w-2xl space-y-8">
      <h1 className="text-4xl font-bold">{t("title")}</h1>
      <section>
        <h2 className="text-xl font-bold">{t("founderTitle")}</h2>
        <div className="mt-3 flex gap-4">
          {/* Emplacement photo : vide par défaut */}
          <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded border border-dashed border-line text-center text-xs text-muted">
            {t("photo")}
          </div>
          <p>{t("founderText")}</p>
        </div>
      </section>
      <section>
        <h2 className="text-xl font-bold">{t("methodTitle")}</h2>
        <p className="mt-2 text-muted">{t("method")}</p>
      </section>
      <section>
        <h2 className="text-xl font-bold">{t("valuesTitle")}</h2>
        <ul className="mt-2 list-disc pl-5 text-muted">
          {values.map((v) => (
            <li key={v}>{v}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
