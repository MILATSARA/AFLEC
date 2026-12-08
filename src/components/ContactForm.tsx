"use client";

import { useActionState, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { leadServices, sectors } from "@/config/site";
import { submitLead, type ContactState } from "@/app/(site)/[locale]/contact/actions";

const initial: ContactState = { status: "idle" };
const field = "mt-1 w-full rounded border border-line bg-white px-3 py-2";

export function ContactForm({ defaultService }: { defaultService?: string }) {
  const t = useTranslations("contact");
  const locale = useLocale();
  const [state, action, pending] = useActionState(submitLead, initial);
  const [startedAt] = useState(() => Date.now());
  const err = (name: string) =>
    state.errors?.[name] ? t(`errors.${state.errors[name]}` as "errors.email") : null;

  if (state.status === "ok") {
    return (
      <div role="status" className="rounded-lg border border-grow bg-white p-6">
        <h2 className="text-xl font-bold">{t("successTitle")}</h2>
        <p className="mt-2 text-muted">{t("successText")}</p>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="startedAt" value={startedAt} />
      {/* Honeypot : invisible pour les humains */}
      <div aria-hidden="true" className="absolute -left-[9999px]">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      {state.status === "error" && !state.errors ? (
        <p role="alert" className="rounded border border-ochre bg-white p-3 text-sm">
          {t(`errors.${state.code ?? "generic"}`)}
        </p>
      ) : null}

      <div>
        <label htmlFor="fullName">{t("fullName")} *</label>
        <input id="fullName" name="fullName" required autoComplete="name" className={field} aria-invalid={!!err("fullName")} />
        {err("fullName") ? <p className="mt-1 text-sm text-red-700">{err("fullName")}</p> : null}
      </div>
      <div>
        <label htmlFor="organisation">
          {t("organisation")} ({t("optional")})
        </label>
        <input id="organisation" name="organisation" autoComplete="organization" className={field} />
      </div>
      <div>
        <label htmlFor="email">{t("email")} *</label>
        <input id="email" name="email" type="email" required autoComplete="email" className={field} aria-invalid={!!err("email")} />
        {err("email") ? <p className="mt-1 text-sm text-red-700">{err("email")}</p> : null}
      </div>
      <div>
        <label htmlFor="phone">
          {t("phone")} ({t("optional")})
        </label>
        <input id="phone" name="phone" type="tel" autoComplete="tel" className={field} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="sector">{t("sector")}</label>
          <select id="sector" name="sector" defaultValue="autre" className={field}>
            {sectors.map((s) => (
              <option key={s} value={s}>
                {t(`sectors.${s}`)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="service">{t("service")}</label>
          <select id="service" name="service" defaultValue={defaultService ?? "diagnostic"} className={field}>
            {leadServices.map((s) => (
              <option key={s} value={s}>
                {t(`services.${s}`)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="message">{t("message")} *</label>
        <textarea id="message" name="message" required rows={6} minLength={20} maxLength={2000} className={field} aria-invalid={!!err("message")} />
        {err("message") ? <p className="mt-1 text-sm text-red-700">{err("message")}</p> : null}
      </div>
      <div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="consent" required className="mt-1" />
          <span>
            {t("consent")} <Link href="/confidentialite" className="underline">{t("privacyLink")}</Link>
          </span>
        </label>
        {err("consent") ? <p className="mt-1 text-sm text-red-700">{err("consent")}</p> : null}
      </div>
      <button
        type="submit"
        disabled={pending}
        className="rounded bg-ink px-5 py-3 font-semibold text-paper disabled:opacity-60"
      >
        {pending ? t("sending") : t("submit")}
      </button>
    </form>
  );
}
