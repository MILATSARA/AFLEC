import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { z } from "zod";
import { asLocale } from "@/lib/seo";
import { getClientSession } from "@/lib/portal/server/session";
import { PaymentPanel } from "@/components/PaymentPanel";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** Règlement d'une facture depuis l'espace client (le lien personnel du devis n'est pas nécessaire). */
export default async function InvoicePayPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale: rawLocale, id } = await params;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "portal" });
  const session = await getClientSession();
  if (!session) redirect(`/${locale}/espace/connexion`);
  if (!z.uuid().safeParse(id).success) notFound();
  // La session ne voit que ses factures (RLS) : une facture d'un autre client donne un 404.
  const { data: invoice } = await session.db.from("invoices").select("id").eq("id", id).maybeSingle();
  if (!invoice) notFound();

  return (
    <div className="max-w-3xl">
      <p><Link className="underline" href={`/${locale}/espace`}>← {t("backToSpace")}</Link></p>
      <PaymentPanel locale={locale} scope="espace" invoiceId={invoice.id} />
    </div>
  );
}
