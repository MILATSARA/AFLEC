import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale } from "@/lib/seo";
import { SubmitButton } from "@/components/SubmitButton";
import { parseOtpType } from "@/lib/portal/otp";
import { confirmLoginAction } from "../actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * Atterrissage du lien de connexion. Ouvrir le lien ne consomme rien : la connexion n'est faite qu'au clic sur
 * le bouton, sinon un antivirus de messagerie qui « visite » le lien le rendrait inutilisable.
 */
export default async function CallbackPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ token_hash?: string; type?: string }>;
}) {
  const { locale: rawLocale } = await params;
  const { token_hash: tokenHash, type } = await searchParams;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "portal" });
  if (!tokenHash || !/^[A-Za-z0-9_-]{16,200}$/.test(tokenHash)) redirect(`/${locale}/espace/connexion?e=expired`);

  return (
    <div className="max-w-md">
      <h1 className="text-3xl font-bold">{t("confirmTitle")}</h1>
      <p className="mt-3 text-muted">{t("confirmText")}</p>
      <form action={confirmLoginAction} className="mt-5">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="token_hash" value={tokenHash} />
        <input type="hidden" name="type" value={parseOtpType(type)} />
        <SubmitButton>{t("confirmButton")}</SubmitButton>
      </form>
    </div>
  );
}
