import { use } from "react";
import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { ContactForm } from "@/components/ContactForm";
import { leadServices, site } from "@/config/site";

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
