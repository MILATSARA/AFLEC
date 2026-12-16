"use client";

import { useActionState, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { signupAction, type SignupState } from "@/app/(site)/[locale]/boutique/actions";

const initial: SignupState = { status: "idle" };
const KNOWN = new Set(["email_invalid", "consent_required", "product_invalid", "unavailable", "rate", "generic"]);

/** Inscription à une ressource gratuite : e-mail + case de consentement (jamais cochée d'avance). */
export function LeadMagnetForm({ slug }: { slug: string }) {
  const t = useTranslations("shop.signup");
  const locale = useLocale();
  const [state, action, pending] = useActionState(signupAction, initial);
  const [startedAt] = useState(() => Date.now());
  const msg = (key: string | undefined) => (key ? t(`errors.${KNOWN.has(key) ? key : "generic"}`) : null);

  if (state.status === "sent") {
    return <p role="status" className="rounded border border-grow bg-white p-4">{t("sent")}</p>;
  }
  const emailErr = msg(state.errors?.email);
  const consentErr = msg(state.errors?.consent);
  const generalErr = msg(state.code ?? state.errors?.slug);

  return (
    <form action={action} className="space-y-4 rounded-lg border border-line bg-white p-5" noValidate>
      <h2 className="text-xl font-semibold">{t("title")}</h2>
      <p className="text-sm text-muted">{t("intro")}</p>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="startedAt" value={startedAt} />
      <div aria-hidden="true" className="absolute -left-[9999px]">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      {generalErr ? <p role="alert" className="rounded border border-ochre bg-white p-3 text-sm">{generalErr}</p> : null}
      <div>
        <label htmlFor="lead-email">{t("email")} *</label>
        <input
          id="lead-email"
          name="email"
          type="email"
          required
          autoComplete="email"
          defaultValue={state.email}
          aria-invalid={!!emailErr}
          className="mt-1 block w-full rounded border border-line bg-white px-3 py-2"
        />
        {emailErr ? <p className="mt-1 text-sm text-red-700">{emailErr}</p> : null}
      </div>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="consent" required aria-invalid={!!consentErr} className="mt-1 h-5 w-5" />
        <span>
          {t("consent")}{" "}
          <a href={`/${locale}/confidentialite`} className="underline">{t("privacy")}</a>
        </span>
      </label>
      {consentErr ? <p className="text-sm text-red-700">{consentErr}</p> : null}
      <button type="submit" disabled={pending} aria-disabled={pending} className="min-h-11 rounded bg-ink px-5 py-3 font-semibold text-paper disabled:opacity-60">
        {pending ? t("pending") : t("submit")}
      </button>
    </form>
  );
}
