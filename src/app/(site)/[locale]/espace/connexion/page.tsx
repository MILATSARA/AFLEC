import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale } from "@/lib/seo";
import { getClientSession } from "@/lib/portal/server/session";
import { SubmitButton } from "@/components/SubmitButton";
import { requestLoginAction } from "../actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ sent?: string; e?: string }>;
}) {
  const { locale: rawLocale } = await params;
  const { sent, e } = await searchParams;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "portal" });
  if (await getClientSession()) redirect(`/${locale}/espace`);

  return (
    <div className="max-w-md">
      <h1 className="text-3xl font-bold">{t("loginTitle")}</h1>
      {sent ? (
        <p role="status" className="mt-4 rounded border border-grow bg-white p-4">{t("sent")}</p>
      ) : (
        <>
          <p className="mt-3 text-muted">{t("loginIntro")}</p>
          {e === "expired" ? <p role="alert" className="mt-4 rounded border border-ochre bg-white p-3 text-sm">{t("expired")}</p> : null}
          {e === "email" ? <p role="alert" className="mt-4 rounded border border-ochre bg-white p-3 text-sm">{t("emailInvalid")}</p> : null}
          <form action={requestLoginAction} className="mt-5 space-y-4">
            <input type="hidden" name="locale" value={locale} />
            <div aria-hidden="true" className="absolute -left-[9999px]">
              <label>
                Website
                <input type="text" name="website" tabIndex={-1} autoComplete="off" />
              </label>
            </div>
            <div>
              <label htmlFor="email">{t("email")}</label>
              <input
                id="email"
                name="email"
                type="email"
                required
                autoComplete="email"
                className="mt-1 block w-full rounded border border-line bg-white px-3 py-2"
              />
            </div>
            <SubmitButton>{t("sendLink")}</SubmitButton>
          </form>
        </>
      )}
    </div>
  );
}
