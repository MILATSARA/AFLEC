import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { verifyUnsubscribe } from "@/lib/newsletter";
import { asLocale, pageMetadata } from "@/lib/seo";
import { NewsletterAction } from "@/components/NewsletterAction";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "newsletter.unsubscribe" });
  return pageMetadata({ locale: asLocale(locale), path: "/newsletter/desinscription", title: t("title"), noindex: true });
}

export default async function UnsubscribePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ id?: string; sig?: string }>;
}) {
  const { locale } = await params;
  const { id, sig } = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations("newsletter.unsubscribe");
  // La signature est vérifiée dès l'affichage ; la désinscription n'a lieu qu'au clic sur le bouton.
  const valid =
    typeof id === "string" &&
    typeof sig === "string" &&
    verifyUnsubscribe(id, sig, process.env.NEWSLETTER_SECRET ?? "");
  return (
    <div className="max-w-xl">
      <h1 className="text-3xl font-bold">{t("title")}</h1>
      {valid ? (
        <>
          <p className="mt-3 mb-6 text-muted">{t("text")}</p>
          <NewsletterAction kind="unsubscribe" fields={{ id, sig }} />
        </>
      ) : (
        <p role="alert" className="mt-4 rounded border border-ochre bg-white p-3">{t("invalid")}</p>
      )}
    </div>
  );
}
