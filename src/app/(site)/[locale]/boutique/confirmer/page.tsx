import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale } from "@/lib/seo";
import { pickLabel } from "@/lib/i18n-server";
import { previewSignupToken } from "@/lib/shop/server/lead-magnets";
import { SubmitButton } from "@/components/SubmitButton";
import { confirmSignupAction } from "../actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * Le lien de l'e-mail n'affiche qu'un bouton : la confirmation se fait par un clic (POST). Un robot de messagerie
 * qui ouvre le lien pour l'analyser ne confirme donc rien et ne consomme pas le jeton.
 */
export default async function ConfirmSignupPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ t?: string; e?: string }>;
}) {
  const { locale: rawLocale } = await params;
  const { t: token = "", e } = await searchParams;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "shop.confirm" });

  const preview = e ? null : await previewSignupToken(token);
  if (!preview) {
    return (
      <div className="max-w-xl">
        <h1 className="text-3xl font-bold">{t("title")}</h1>
        <p role="alert" className="mt-4 rounded border border-ochre bg-white p-3">{e === "expired" ? t("expired") : t("invalid")}</p>
        <p className="mt-6">
          <Link href={`/${locale}/boutique`} className="underline">{t("toShop")}</Link>
        </p>
      </div>
    );
  }
  return (
    <div className="max-w-xl">
      <h1 className="text-3xl font-bold">{t("title")}</h1>
      <p className="mt-3 text-muted">{t("intro", { title: pickLabel(preview.title, locale) })}</p>
      <form action={confirmSignupAction} className="mt-6">
        <input type="hidden" name="t" value={token} />
        <input type="hidden" name="locale" value={locale} />
        <SubmitButton>{t("button")}</SubmitButton>
      </form>
    </div>
  );
}
