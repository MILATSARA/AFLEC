import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale } from "@/lib/seo";
import { findSubscriptionByToken } from "@/lib/subscriptions/server/data";
import { SubscriptionCard } from "@/components/SubscriptionCard";
import { PaymentPanel } from "@/components/PaymentPanel";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** Suivi d'un abonnement par son lien personnel : statut, période, facture à régler, résiliation. */
export default async function SubscriptionTrackingPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; token: string }>;
  searchParams: Promise<{ sub?: string }>;
}) {
  const [{ locale: raw, token }, { sub }] = await Promise.all([params, searchParams]);
  const locale = asLocale(raw);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "subscription" });

  const bundle = await findSubscriptionByToken(token);
  if (!bundle) {
    return (
      <div className="max-w-xl">
        <h1 className="text-3xl font-bold">{t("metaTitle")}</h1>
        <p role="alert" className="mt-4 rounded border border-ochre bg-white p-3">{t("invalidLink")}</p>
      </div>
    );
  }

  const open = bundle.invoices.find((i) => i.status === "emise") ?? null;
  return (
    <div className="max-w-3xl space-y-6">
      <SubscriptionCard bundle={bundle} locale={locale} scope="token" token={token} flash={sub} />
      <p className="text-sm text-muted">{t("trackBookmark")}</p>
      {open ? <PaymentPanel locale={locale} scope="abonnement" token={token} invoiceId={open.id} /> : null}
    </div>
  );
}
