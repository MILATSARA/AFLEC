import { use } from "react";
import { useTranslations } from "next-intl";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale, pageMetadata } from "@/lib/seo";
import { ContactForm } from "@/components/ContactForm";
import { leadServices, site } from "@/config/site";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "contact" });
  return pageMetadata({ locale: asLocale(locale), path: "/contact", title: t("title"), description: t("intro", { hours: site.replyDelayHours }) });
}

export default function ContactPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ service?: string }>;
}) {
  const { locale } = use(params);
  const { service } = use(searchParams);
  setRequestLocale(locale);
  const t = useTranslations("contact");
  const defaultService = leadServices.find((s) => s === service);
  return (
    <div className="max-w-xl">
      <h1 className="text-4xl font-bold">{t("title")}</h1>
      <p className="mt-2 mb-8 text-muted">{t("intro", { hours: site.replyDelayHours })}</p>
      <ContactForm defaultService={defaultService} />
    </div>
  );
}
