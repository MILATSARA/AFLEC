import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale, pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "cgv" });
  return pageMetadata({ locale: asLocale(locale), path: "/cgv", title: t("title") });
}

export default async function TermsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("cgv");
  const sections = t.raw("sections") as { title: string; text: string }[];
  return (
    <div className="max-w-2xl">
      <h1 className="text-4xl font-bold">{t("title")}</h1>
      <p role="note" className="mt-3 rounded border border-ochre bg-white p-3 text-sm">{t("draft")}</p>
      <ol className="mt-6 space-y-6">
        {sections.map((s, i) => (
          <li key={s.title}>
            <h2 className="text-lg font-bold">{i + 1}. {s.title}</h2>
            <p className="mt-1 text-muted">{s.text}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
