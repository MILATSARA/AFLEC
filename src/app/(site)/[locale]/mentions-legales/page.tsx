import { use } from "react";
import { useTranslations } from "next-intl";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale, pageMetadata } from "@/lib/seo";
import { site } from "@/config/site";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "legal" });
  return pageMetadata({ locale: asLocale(locale), path: "/mentions-legales", title: t("mentionsTitle"), description: t("mentionsIntro") });
}

export default function LegalPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations("legal");
  const rows: [string, string][] = [
    [t("owner"), site.legal.owner],
    [t("nif"), site.legal.nif],
    [t("stat"), site.legal.stat],
    [t("address"), site.legal.address],
    [t("host"), site.legal.host],
  ];
  return (
    <div className="max-w-2xl">
      <h1 className="text-4xl font-bold">{t("mentionsTitle")}</h1>
      <p className="mt-2 text-muted">{t("mentionsIntro")}</p>
      <dl className="mt-6 space-y-3">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt className="font-semibold">{k}</dt>
            <dd className="text-muted">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-8 text-sm text-muted">{t("draft")}</p>
    </div>
  );
}
