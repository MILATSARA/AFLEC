"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { SECTORS } from "@/lib/commercial/order";
import { submitOrderAction, type OrderState } from "@/app/(site)/[locale]/commande/actions";

const initial: OrderState = { status: "idle" };
const field = "mt-1 block w-full rounded border border-line bg-white px-3 py-2";
const KNOWN = new Set([
  "name_required", "email_invalid", "goal_short", "data_short", "link_invalid", "terms_required", "key_invalid",
  "price_changed", "closed", "empty", "rate", "generic",
]);

export function OrderForm({ idempotencyKey, expectedTotal }: { idempotencyKey: string; expectedTotal: number }) {
  const t = useTranslations("order");
  const locale = useLocale();
  const [state, action, pending] = useActionState(submitOrderAction, initial);
  const router = useRouter();
  // Prix changés : on recharge le récapitulatif serveur (nouveau total attendu, nouvelle clé).
  useEffect(() => {
    if (state.code === "price_changed") router.refresh();
  }, [state, router]);
  const v = state.values ?? {};
  const [startedAt] = useState(() => Date.now());

  const msg = (key: string | undefined) => (key ? t(`errors.${KNOWN.has(key) ? key : "generic"}`) : null);
  const fieldErr = (name: string) => msg(state.errors?.[name]);
  const generalErr = msg(state.code);

  return (
    <form action={action} className="space-y-6" noValidate>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <input type="hidden" name="expectedTotal" value={expectedTotal} />
      <input type="hidden" name="startedAt" value={startedAt} />
      <div aria-hidden="true" className="absolute -left-[9999px]">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      {generalErr ? <p role="alert" className="rounded border border-ochre bg-white p-3 text-sm">{generalErr}</p> : null}

      <fieldset className="space-y-4">
        <legend className="text-xl font-semibold">{t("yourDetails")}</legend>
        <div>
          <label htmlFor="name">{t("name")} *</label>
          <input id="name" name="name" defaultValue={v.name} required autoComplete="name" className={field} aria-invalid={!!fieldErr("name")} />
          {fieldErr("name") ? <p className="mt-1 text-sm text-red-700">{fieldErr("name")}</p> : null}
        </div>
        <div>
          <label htmlFor="email">{t("email")} *</label>
          <input id="email" name="email" type="email" defaultValue={v.email} required autoComplete="email" className={field} aria-invalid={!!fieldErr("email")} />
          {fieldErr("email") ? <p className="mt-1 text-sm text-red-700">{fieldErr("email")}</p> : null}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="phone">{t("phone")} ({t("optional")})</label>
            <input id="phone" name="phone" type="tel" defaultValue={v.phone} autoComplete="tel" className={field} />
          </div>
          <div>
            <label htmlFor="country">{t("country")} ({t("optional")})</label>
            <input id="country" name="country" defaultValue={v.country} autoComplete="country-name" className={field} />
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="text-xl font-semibold">{t("brief")}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="organisation">{t("organisation")} ({t("optional")})</label>
            <input id="organisation" name="organisation" defaultValue={v.organisation} autoComplete="organization" className={field} />
          </div>
          <div>
            <label htmlFor="sector">{t("sector")}</label>
            <select id="sector" name="sector" defaultValue={v.sector || "autre"} className={field}>
              {SECTORS.map((s) => (
                <option key={s} value={s}>{t(`sectors.${s}`)}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="goal">{t("goal")} *</label>
          <textarea id="goal" name="goal" defaultValue={v.goal} rows={4} required minLength={20} maxLength={2000} aria-describedby="goal-help" className={field} aria-invalid={!!fieldErr("goal")} />
          <p id="goal-help" className="text-sm text-muted">{t("goalHelp")}</p>
          {fieldErr("goal") ? <p className="mt-1 text-sm text-red-700">{fieldErr("goal")}</p> : null}
        </div>
        <div>
          <label htmlFor="dataDescription">{t("dataDescription")} *</label>
          <textarea id="dataDescription" name="dataDescription" defaultValue={v.dataDescription} rows={4} required minLength={10} maxLength={2000} aria-describedby="data-help" className={field} aria-invalid={!!fieldErr("dataDescription")} />
          <p id="data-help" className="text-sm text-muted">{t("dataDescriptionHelp")}</p>
          {fieldErr("dataDescription") ? <p className="mt-1 text-sm text-red-700">{fieldErr("dataDescription")}</p> : null}
        </div>
        <div>
          <label htmlFor="dataLink">{t("dataLink")}</label>
          <input id="dataLink" name="dataLink" type="url" defaultValue={v.dataLink} inputMode="url" placeholder="https://" aria-describedby="link-help" className={field} aria-invalid={!!fieldErr("dataLink")} />
          <p id="link-help" className="text-sm text-muted">{t("dataLinkHelp")}</p>
          {fieldErr("dataLink") ? <p className="mt-1 text-sm text-red-700">{fieldErr("dataLink")}</p> : null}
        </div>
      </fieldset>

      <fieldset className="space-y-4 rounded border border-line bg-white p-4">
        <legend className="px-1 text-xl font-semibold">{t("signerName")}</legend>
        <div>
          <label htmlFor="signerName">{t("signerName")} *</label>
          <input id="signerName" name="signerName" defaultValue={v.signerName} required autoComplete="name" className={field} aria-invalid={!!fieldErr("signerName")} />
          {fieldErr("signerName") ? <p className="mt-1 text-sm text-red-700">{fieldErr("signerName")}</p> : null}
        </div>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" name="acceptTerms" defaultChecked={state.acceptTerms} required className="mt-1 h-5 w-5" aria-invalid={!!fieldErr("acceptTerms")} />
          <span>
            {t("terms")}{" "}
            <a href={`/${locale}/cgv`} target="_blank" rel="noreferrer" className="underline">{t("termsLinks")}</a>
          </span>
        </label>
        {fieldErr("acceptTerms") ? <p className="text-sm text-red-700">{fieldErr("acceptTerms")}</p> : null}
      </fieldset>

      <button type="submit" disabled={pending} className="min-h-11 rounded bg-ink px-6 py-3 font-semibold text-paper disabled:opacity-60">
        {pending ? t("submitting") : t("submit")}
      </button>
    </form>
  );
}
