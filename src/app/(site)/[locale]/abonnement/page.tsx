import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { DELIVERY_MAX_DAYS } from "@/config/site";
import { getSettings } from "@/lib/settings";
import { asLocale, pageMetadata } from "@/lib/seo";
import { formatMoney } from "@/lib/commercial/money";
import { intervalOf, listActivePlans } from "@/lib/subscriptions/server/data";
import { pickList, pickText } from "@/lib/subscriptions/format";

export const revalidate = 300;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = asLocale(raw);
  const t = await getTranslations({ locale, namespace: "subscription" });
  return pageMetadata({ locale, path: "/abonnement", title: t("metaTitle"), description: t("metaDescription") });
}

/** Offre de l'abonnement AFLEC Suivi : contenu, délai de rapport, conditions de résiliation, souscription. */
export default async function SubscriptionOfferPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = asLocale(raw);
  setRequestLocale(locale);
  const [t, settings, plans] = await Promise.all([getTranslations({ locale, namespace: "subscription" }), getSettings(), listActivePlans()]);
  const open = settings.subscriptionEnabled && plans.length > 0;

  return (
    <div className="max-w-3xl">
      <h1 className="text-4xl font-bold">{t("title")}</h1>
      <p className="mt-3 text-lg text-muted">{t("intro")}</p>

      {plans.length === 0 ? <p className="mt-6 rounded border border-line bg-white p-3">{t("noPlan")}</p> : null}

      <div className="mt-6 space-y-6">
        {plans.map((p) => (
          <section key={p.id} aria-labelledby={`plan-${p.code}`} className="rounded border border-line bg-white p-5">
            <h2 id={`plan-${p.code}`} className="text-2xl font-semibold">{pickText(p.name, locale)}</h2>
            <p className="mt-1 text-muted">{pickText(p.description, locale)}</p>
            <p className="mt-3 text-2xl font-bold">
              {settings.showPrices ? t(`pricePer.${intervalOf(p.interval)}`, { price: formatMoney(p.price_mga * 100, "MGA", locale) }) : t("priceOnRequest")}
            </p>
            {settings.showPrices ? <p className="mt-1 text-sm text-muted">{t("priceNote")}</p> : null}
            <h3 className="mt-4 text-lg font-semibold">{t("included")}</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {pickList(p.included, locale).map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            {open ? (
              <p className="mt-5">
                <Link href={`/abonnement/souscrire?plan=${encodeURIComponent(p.code)}`} className="inline-block min-h-11 rounded bg-ink px-5 py-3 font-semibold text-paper">
                  {t("subscribe")}
                </Link>
              </p>
            ) : null}
          </section>
        ))}
      </div>

      {settings.subscriptionTrialDays > 0 ? (
        <p className="mt-4 rounded border border-grow bg-white p-3 text-sm">{t("trial", { days: settings.subscriptionTrialDays })}</p>
      ) : null}

      {!open ? (
        <div className="mt-6 rounded border border-ochre bg-white p-4">
          <h2 className="text-xl font-semibold">{t("closedTitle")}</h2>
          <p className="mt-1">{t("closed")}</p>
          <p className="mt-3">
            <Link href="/contact?service=abonnement" className="inline-block min-h-11 rounded border border-ink px-5 py-3 font-semibold">
              {t("contact")}
            </Link>
          </p>
        </div>
      ) : null}

      <section aria-labelledby="how" className="mt-10">
        <h2 id="how" className="text-2xl font-semibold">{t("howTitle")}</h2>
        <ol className="mt-3 list-decimal space-y-1 pl-5">
          <li>{t("how1")}</li>
          <li>{t("how2")}</li>
          <li>{t("how3")}</li>
          <li>{t("how4", { days: DELIVERY_MAX_DAYS })}</li>
        </ol>
        <p className="mt-3">{t("noDebit")}</p>
      </section>

      <section aria-labelledby="unpaid" className="mt-8">
        <h2 id="unpaid" className="text-2xl font-semibold">{t("unpaidTitle")}</h2>
        <p className="mt-2">{t("unpaid")}</p>
      </section>

      <section aria-labelledby="cancel" className="mt-8">
        <h2 id="cancel" className="text-2xl font-semibold">{t("cancelTitle")}</h2>
        <p className="mt-2">{t("cancel")}</p>
      </section>

      <p className="mt-8 text-sm text-muted">{t("legalDraft")}</p>
    </div>
  );
}
