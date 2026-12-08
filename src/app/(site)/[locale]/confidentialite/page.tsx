import { use } from "react";
import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";

export default function PrivacyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations("legal");
  const sections = t.raw("privacySections") as { title: string; text: string }[];
  return (
    <div className="max-w-2xl">
      <h1 className="text-4xl font-bold">{t("privacyTitle")}</h1>
      <div className="mt-6 space-y-6">
        {sections.map((s) => (
          <section key={s.title}>
            <h2 className="text-lg font-bold">{s.title}</h2>
            <p className="mt-1 text-muted">{s.text}</p>
          </section>
        ))}
      </div>
      <p className="mt-8 text-sm text-muted">{t("draft")}</p>
    </div>
  );
}
