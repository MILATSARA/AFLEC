import type { Metadata } from "next";
import { randomBytes } from "node:crypto";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { DELIVERY_MAX_DAYS } from "@/config/site";
import { getSettings } from "@/lib/settings";
import { asLocale } from "@/lib/seo";
import { formatMoney } from "@/lib/commercial/money";
import { intervalOf, listActivePlans } from "@/lib/subscriptions/server/data";
import { pickList, pickText } from "@/lib/subscriptions/format";
import { SubscribeForm } from "@/components/SubscribeForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Formulaire de souscription. Le prix affiché est celui que la base vérifiera à la validation. */
export default async function SubscribePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ plan?: string }>;
}) {
  const [{ locale: raw }, { plan: wanted }] = await Promise.all([params, searchParams]);
  const locale = asLocale(raw);
  setRequestLocale(locale);
  const [t, settings, plans] = await Promise.all([getTranslations({ locale, namespace: "subscription" }), getSettings(), listActivePlans()]);

  if (!settings.subscriptionEnabled || plans.length === 0) {
    return (
      <div className="max-w-xl">
        <h1 className="text-3xl font-bold">{t("closedTitle")}</h1>
        <p className="mt-3 text-muted">{t("closed")}</p>
        <p className="mt-6">
          <Link href="/contact?service=abonnement" className="inline-block min-h-11 rounded bg-ink px-5 py-3 font-semibold text-paper">{t("contact")}</Link>
        </p>
      </div>
    );
  }

  const plan = plans.find((p) => p.code === wanted) ?? plans[0];
  const interval = intervalOf(plan.interval);
  return (
    <div className="max-w-3xl">
      <h1 className="text-3xl font-bold">{t("formTitle")}</h1>
      <p className="mt-2 text-muted">{t("formIntro")}</p>

      <section aria-labelledby="recap" className="mt-6 rounded border border-line bg-white p-4">
        <h2 id="recap" className="text-xl font-semibold">{t("summary")}</h2>
        <p className="mt-2 font-semibold">{pickText(plan.name, locale)}</p>
        <p className="text-2xl font-bold">{t(`pricePer.${interval}`, { price: formatMoney(plan.price_mga * 100, "MGA", locale) })}</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          {pickList(plan.included, locale).map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
        <p className="mt-3 text-sm">{t("how4", { days: DELIVERY_MAX_DAYS })}</p>
        <p className="mt-1 text-sm">{t("cancel")}</p>
        {settings.subscriptionTrialDays > 0 ? <p className="mt-1 text-sm font-semibold">{t("trial", { days: settings.subscriptionTrialDays })}</p> : null}
        <p className="mt-1 text-sm text-muted">{t("legalDraft")}</p>
      </section>

      <div className="mt-6">
        <SubscribeForm planCode={plan.code} expectedPrice={plan.price_mga * 100} idempotencyKey={randomBytes(18).toString("base64url")} />
      </div>
    </div>
  );
}
