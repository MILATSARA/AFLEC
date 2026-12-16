import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale } from "@/lib/seo";
import { formatDate } from "@/lib/format";
import { pickLabel } from "@/lib/i18n-server";
import { GRANT_MAX_RENEWALS } from "@/lib/shop/products";
import { findGrantByToken } from "@/lib/shop/server/grants";
import { SubmitButton } from "@/components/SubmitButton";
import { renewGrantAction } from "../../actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const FLASH = new Set(["ok", "limit", "error", "signup"]);

/**
 * Page personnelle d'un droit de téléchargement (lien reçu par e-mail) : l'identifiant ET le jeton sont exigés.
 * Les fichiers ne sont jamais liés directement : chaque bouton passe par la route qui vérifie, compte et signe.
 */
export default async function GrantPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; grantId: string }>;
  searchParams: Promise<{ t?: string; r?: string }>;
}) {
  const { locale: rawLocale, grantId } = await params;
  const { t: token = "", r = "" } = await searchParams;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "shop.grant" });

  const grant = await findGrantByToken(grantId, token);
  if (!grant) {
    return (
      <div className="max-w-xl">
        <h1 className="text-3xl font-bold">{t("title")}</h1>
        <p role="alert" className="mt-4 rounded border border-ochre bg-white p-3">{t("invalid")}</p>
        <p className="mt-6"><Link href={`/${locale}/boutique`} className="underline">{t("toShop")}</Link></p>
      </div>
    );
  }

  const left = Math.max(grant.maxDownloads - grant.used, 0);
  const canRenew = grant.state !== "ok" && grant.source === "order";
  const flash = FLASH.has(r) ? r : "";

  return (
    <div className="max-w-2xl">
      <h1 className="text-3xl font-bold">{t("title")}</h1>
      <h2 className="mt-4 text-xl font-semibold">{pickLabel(grant.title, locale)}</h2>
      {flash === "ok" ? <p role="status" className="mt-3 rounded border border-grow bg-white p-3 text-sm">{t("renewed")}</p> : null}
      {flash === "limit" ? <p role="alert" className="mt-3 rounded border border-ochre bg-white p-3 text-sm">{t("renewLimit")}</p> : null}
      {flash === "error" ? <p role="alert" className="mt-3 rounded border border-ochre bg-white p-3 text-sm">{t("renewError")}</p> : null}
      {flash === "signup" ? <p role="status" className="mt-3 rounded border border-line bg-white p-3 text-sm">{t("renewSignup")}</p> : null}

      <p className="mt-2 text-sm text-muted">
        {t("valid", { date: formatDate(grant.expiresAt, locale) })} · {t("remaining", { left, max: grant.maxDownloads })}
      </p>

      {grant.state === "ok" ? (
        <section aria-labelledby="files" className="mt-6">
          <h3 id="files" className="font-semibold">{t("files")}</h3>
          <ul className="mt-2 divide-y divide-line rounded border border-line bg-white">
            {grant.files.map((f, i) => (
              <li key={f.path} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <span>{f.name}</span>
                <a
                  href={`/api/boutique/telechargement/${encodeURIComponent(grantId)}?t=${encodeURIComponent(token)}&f=${i}`}
                  className="inline-flex min-h-11 items-center rounded bg-ink px-4 py-2 text-sm font-semibold text-paper"
                >
                  {t("download")}
                  <span className="sr-only"> : {f.name}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <div className="mt-6 rounded border border-ochre bg-white p-4">
          <p role="alert" className="font-semibold">{grant.state === "expired" ? t("expired") : t("exhausted")}</p>
          {canRenew ? (
            grant.renewals >= GRANT_MAX_RENEWALS ? (
              <p className="mt-2 text-sm">{t("renewLimit")}</p>
            ) : (
              <form action={renewGrantAction} className="mt-3">
                <p className="mb-3 text-sm text-muted">{t("renewHelp")}</p>
                <input type="hidden" name="grantId" value={grantId} />
                <input type="hidden" name="t" value={token} />
                <input type="hidden" name="locale" value={locale} />
                <SubmitButton>{t("renew")}</SubmitButton>
              </form>
            )
          ) : (
            <p className="mt-2 text-sm">{t("renewSignup")}</p>
          )}
          <p className="mt-3 text-sm"><Link href={`/${locale}/contact`} className="underline">{t("contact")}</Link></p>
        </div>
      )}
    </div>
  );
}
