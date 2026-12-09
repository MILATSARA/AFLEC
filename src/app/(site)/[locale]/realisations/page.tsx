import { use } from "react";
import { useTranslations } from "next-intl";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale, pageMetadata } from "@/lib/seo";

const cases = ["meal", "climat", "anomalies"] as const;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "work" });
  return pageMetadata({ locale: asLocale(locale), path: "/realisations", title: t("title"), description: t("intro") });
}

export default function WorkPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations("work");
  return (
    <div>
      <h1 className="text-4xl font-bold">{t("title")}</h1>
      <p className="mt-2 max-w-2xl text-muted">{t("intro")}</p>
      <div className="mt-8 space-y-6">
        {cases.map((c) => (
          <article key={c} className="rounded-lg border border-line bg-white p-6">
            <p className="inline-block rounded bg-ochre px-2 py-1 text-xs font-bold text-ink">{t("banner")}</p>
            <h2 className="mt-3 text-xl font-bold">{t(`cases.${c}.title`)}</h2>
            <dl className="mt-3 space-y-3 text-sm">
              {(["problem", "method", "result", "tool"] as const).map((k) => (
                <div key={k}>
                  <dt className="font-semibold">{t(k)}</dt>
                  <dd className="text-muted">{t(`cases.${c}.${k}`)}</dd>
                </div>
              ))}
            </dl>
          </article>
        ))}
      </div>
    </div>
  );
}
