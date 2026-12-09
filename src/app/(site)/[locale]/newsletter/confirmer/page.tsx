import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { looksLikeToken } from "@/lib/newsletter";
import { asLocale, pageMetadata } from "@/lib/seo";
import { NewsletterAction } from "@/components/NewsletterAction";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "newsletter.confirm" });
  return pageMetadata({ locale: asLocale(locale), path: "/newsletter/confirmer", title: t("title"), noindex: true });
}

export default async function ConfirmPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { locale } = await params;
  const { token } = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations("newsletter.confirm");
  const valid = typeof token === "string" && looksLikeToken(token);
  return (
    <div className="max-w-xl">
      <h1 className="text-3xl font-bold">{t("title")}</h1>
      {valid ? (
        <>
          <p className="mt-3 mb-6 text-muted">{t("text")}</p>
          <NewsletterAction kind="confirm" fields={{ token }} />
        </>
      ) : (
        <p role="alert" className="mt-4 rounded border border-ochre bg-white p-3">{t("invalid")}</p>
      )}
    </div>
  );
}
