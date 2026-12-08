"use client";

import { useTranslations } from "next-intl";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  const t = useTranslations("errors");
  return (
    <div>
      <h1 className="text-4xl font-bold">{t("serverTitle")}</h1>
      <p className="mt-2 text-muted">{t("serverText")}</p>
      <button onClick={reset} className="mt-6 rounded bg-ink px-5 py-3 font-semibold text-paper">
        {t("retry")}
      </button>
    </div>
  );
}
