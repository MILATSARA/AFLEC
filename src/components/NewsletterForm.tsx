"use client";

import { useActionState, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { subscribe, type NewsletterState } from "@/app/(site)/[locale]/newsletter/actions";

const initial: NewsletterState = { status: "idle" };

/** Formulaire d'inscription (pied de page, fond sombre). Double consentement : un e-mail de confirmation suit. */
export function NewsletterForm() {
  const t = useTranslations("newsletter");
  const locale = useLocale();
  const [state, action, pending] = useActionState(subscribe, initial);
  const [startedAt] = useState(() => Date.now());

  if (state.status === "ok") {
    return (
      <p role="status" className="rounded border border-leaf p-3 text-sm">
        {t("sent")}
      </p>
    );
  }

  return (
    <form action={action} className="space-y-2" noValidate>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="startedAt" value={startedAt} />
      <div aria-hidden="true" className="absolute -left-[9999px]">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      {state.status === "error" ? (
        <p role="alert" className="rounded border border-ochre p-2 text-sm">
          {t(`errors.${state.code ?? "generic"}`)}
        </p>
      ) : null}
      <label htmlFor="newsletter-email" className="block font-semibold">
        {t("email")}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id="newsletter-email"
          name="email"
          type="email"
          required
          autoComplete="email"
          className="min-w-0 flex-1 rounded border border-line bg-white px-3 py-2 text-ink"
        />
        <button
          type="submit"
          disabled={pending}
          className="rounded bg-grow px-4 py-2 font-semibold text-ink hover:opacity-90 disabled:opacity-60"
        >
          {pending ? t("sending") : t("submit")}
        </button>
      </div>
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" name="consent" required className="mt-0.5" />
        <span>{t("consent")}</span>
      </label>
    </form>
  );
}
