import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale } from "@/lib/seo";
import { formatDate } from "@/lib/format";
import { pickLabel } from "@/lib/i18n-server";
import { formatMoney, type Currency } from "@/lib/commercial/money";
import { getClientSession } from "@/lib/portal/server/session";
import { loadDashboard, type DashLot } from "@/lib/portal/server/dashboard";
import { SubmitButton } from "@/components/SubmitButton";
import { SubscriptionCard } from "@/components/SubscriptionCard";
import { loadClientSubscriptions, plansToSwitchTo } from "@/lib/subscriptions/server/data";
import { grantPageUrl } from "@/lib/shop/products";
import { listPurchases } from "@/lib/shop/server/grants";
import { grantTokenFor } from "@/lib/shop/server/tokens";
import { postMessageAction, requestCorrectionAction, signOutAction, validateLotAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const FLASH = new Set(["validated", "corrected", "message_sent", "feedback", "message_empty", "rate", "error"]);
const OK_FLASH = new Set(["validated", "corrected", "message_sent"]);

function fmtSize(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} Mo`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${bytes} o`;
}

export default async function EspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ flash?: string; sub?: string }>;
}) {
  const { locale: rawLocale } = await params;
  const { flash, sub } = await searchParams;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "portal" });
  const ts = await getTranslations({ locale, namespace: "subscription" });
  const tp = await getTranslations({ locale, namespace: "shop" });

  const session = await getClientSession();
  if (!session) redirect(`/${locale}/espace/connexion`);
  const data = await loadDashboard(session);
  const subscriptions = await loadClientSubscriptions(session);
  const purchases = await listPurchases(session.db);
  const switchPlans = await Promise.all(subscriptions.map((b) => plansToSwitchTo(b.plan.id)));
  const flashKey = flash && FLASH.has(flash) ? flash : null;

  const countdown = (l: DashLot) => {
    if (l.deliveredAt) return t("deliveredOn", { date: formatDate(l.deliveredAt, locale) });
    if (l.dueAt === null || l.daysLeft === null) return t("lotWaiting");
    if (l.alert === "late") return t("lotLate", { date: formatDate(l.dueAt, locale) });
    if (l.daysLeft <= 0) return t("lotToday");
    return t("lotDaysLeft", { count: l.daysLeft, date: formatDate(l.dueAt, locale) });
  };
  const alertClass = (l: DashLot) =>
    l.alert === "late" ? "font-semibold text-red-700" : l.alert === "j1" ? "inline-block rounded bg-ochre/30 px-1 font-semibold text-ink" : "text-muted";

  return (
    <div className="max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">{t("hello", { name: session.client.name })}</h1>
        <form action={signOutAction}>
          <input type="hidden" name="locale" value={locale} />
          <button type="submit" className="min-h-11 underline">{t("signOut")}</button>
        </form>
      </div>

      {flashKey ? (
        <p role={OK_FLASH.has(flashKey) ? "status" : "alert"} className={`mt-4 rounded border bg-white p-3 text-sm ${OK_FLASH.has(flashKey) ? "border-grow" : "border-ochre"}`}>
          {t(`flash.${flashKey}`)}
        </p>
      ) : null}

      <section aria-labelledby="projects" className="mt-8">
        <h2 id="projects" className="text-2xl font-semibold">{t("projects")}</h2>
        {data.projects.length === 0 ? <p className="mt-2 text-muted">{t("noProjects")}</p> : null}
        {data.projects.map((p) => (
          <article key={p.id} id={`project-${p.id}`} className="mt-4 rounded border border-line bg-white p-4">
            <h3 className="text-xl font-semibold">{pickLabel(p.title, locale)}</h3>
            <p className="mt-1 text-sm">
              <strong>{t(`projectStatus.${p.status}`)}</strong>
              {p.status === "en_attente_acompte" ? <span className="text-muted"> — {t("depositWaiting")}</span> : null}
            </p>

            <h4 className="mt-4 font-semibold">{t("lots")}</h4>
            <ol className="mt-2 space-y-4">
              {p.lots.map((l) => (
                <li key={l.id} id={`lot-${l.id}`} className="rounded border border-line p-3">
                  <p className="font-semibold">
                    {t("lotTitle", { no: l.lotNo, title: pickLabel(l.title, locale) })} · <span className="font-normal">{t(`lotStatus.${l.status}`)}</span>
                  </p>
                  <p className={`mt-1 text-sm ${alertClass(l)}`}>{countdown(l)}</p>

                  {l.files.length > 0 ? (
                    <ul className="mt-2 space-y-1 text-sm">
                      {l.files.map((f) => (
                        <li key={f.id}>
                          <a className="underline" href={`/api/espace/files/${f.id}`}>{t("download")} : {f.name}</a>{" "}
                          <span className="text-muted">({fmtSize(f.size)})</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  {l.status === "a_corriger" && l.clientFeedback ? (
                    <p className="mt-2 rounded border border-line p-2 text-sm">{t("yourRequest", { text: l.clientFeedback })}</p>
                  ) : null}

                  {l.status === "livre" ? (
                    <div className="mt-3 flex flex-wrap items-start gap-3">
                      <form action={validateLotAction}>
                        <input type="hidden" name="locale" value={locale} />
                        <input type="hidden" name="lotId" value={l.id} />
                        <SubmitButton>{t("validate")}</SubmitButton>
                      </form>
                      <details className="min-w-60 flex-1 rounded border border-line p-2">
                        <summary className="min-h-11 cursor-pointer py-2 font-semibold">{t("requestCorrection")}</summary>
                        <form action={requestCorrectionAction} className="mt-2 space-y-2">
                          <input type="hidden" name="locale" value={locale} />
                          <input type="hidden" name="lotId" value={l.id} />
                          <label htmlFor={`fb-${l.id}`}>{t("correctionLabel")}</label>
                          <textarea id={`fb-${l.id}`} name="feedback" rows={3} required minLength={5} maxLength={2000} className="block w-full rounded border border-line px-3 py-2" />
                          <SubmitButton className="rounded border border-ink px-5 py-3 font-semibold">{t("correctionSend")}</SubmitButton>
                        </form>
                      </details>
                    </div>
                  ) : null}
                </li>
              ))}
            </ol>

            <h4 className="mt-5 font-semibold">{t("messages")}</h4>
            {p.messages.length === 0 ? <p className="mt-1 text-sm text-muted">{t("noMessages")}</p> : (
              <ul className="mt-2 space-y-2">
                {p.messages.map((m) => (
                  <li key={m.id} className={`rounded p-2 text-sm ${m.fromClient ? "bg-paper" : "border border-line"}`}>
                    <span className="font-semibold">{m.fromClient ? t("fromYou") : "AFLEC"}</span>{" "}
                    <span className="text-muted">· {formatDate(m.createdAt, locale)}</span>
                    <p className="mt-1 whitespace-pre-wrap">{m.body}</p>
                  </li>
                ))}
              </ul>
            )}
            <form action={postMessageAction} className="mt-3 space-y-2">
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="projectId" value={p.id} />
              <label htmlFor={`msg-${p.id}`}>{t("messageLabel")}</label>
              <textarea id={`msg-${p.id}`} name="body" rows={3} required maxLength={4000} className="block w-full rounded border border-line px-3 py-2" />
              <SubmitButton className="rounded border border-ink px-5 py-3 font-semibold">{t("messageSend")}</SubmitButton>
            </form>
          </article>
        ))}
      </section>

      {subscriptions.length > 0 ? (
        <section aria-labelledby="subscription-section" className="mt-10 space-y-4">
          <h2 id="subscription-section" className="text-2xl font-semibold">{ts("sectionTitle")}</h2>
          {subscriptions.map((b, i) => (
            <SubscriptionCard key={b.subscription.id} bundle={b} locale={locale} scope="espace" flash={sub} otherPlans={switchPlans[i]} />
          ))}
        </section>
      ) : null}

      <section aria-labelledby="purchases" className="mt-10">
        <h2 id="purchases" className="text-2xl font-semibold">{tp("purchases.title")}</h2>
        {purchases.length === 0 ? (
          <p className="mt-2 text-muted">{tp("purchases.empty")}</p>
        ) : (
          <div className="mt-3 space-y-4">
            {purchases.map((o) => (
              <div key={o.orderNumber} className="rounded border border-line bg-white p-4">
                <h3 className="font-semibold">{tp("purchases.order", { number: o.orderNumber })}</h3>
                <ul className="mt-2 space-y-3">
                  {o.grants.map((g) => (
                    <li key={g.id}>
                      <p className="font-medium">{pickLabel(g.title, locale)}</p>
                      <p className="text-sm text-muted">
                        {tp("grant.valid", { date: formatDate(g.expiresAt, locale) })} · {tp("grant.remaining", { left: Math.max(g.maxDownloads - g.used, 0), max: g.maxDownloads })}
                      </p>
                      {g.state === "ok" ? (
                        <ul className="mt-1 flex flex-wrap gap-2">
                          {g.files.map((f, i) => (
                            <li key={f.path}>
                              <a className="inline-flex min-h-11 items-center rounded border border-ink px-3 py-1 text-sm font-semibold" href={`/api/espace/telechargement/${g.id}?f=${i}`}>
                                {tp("purchases.download")} : {f.name}
                              </a>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1 text-sm">
                          {g.state === "expired" ? tp("grant.expired") : tp("grant.exhausted")}{" "}
                          <a className="underline" href={grantPageUrl("", locale, g.id, grantTokenFor(g.id))}>{tp("purchases.open")}</a>
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="invoices" className="mt-10">
        <h2 id="invoices" className="text-2xl font-semibold">{t("invoices")}</h2>
        {data.invoices.length === 0 ? <p className="mt-2 text-muted">{t("noInvoices")}</p> : (
          <ul className="mt-3 space-y-2">
            {data.invoices.map((i) => (
              <li key={i.id} className="rounded border border-line bg-white p-3">
                <p>
                  <strong>{i.number}</strong> · {formatMoney(i.totalCents, (i.currency === "EUR" ? "EUR" : "MGA") as Currency, locale)} ·{" "}
                  {i.pendingVerification ? t("invoiceStatus.verifying") : t(`invoiceStatus.${i.status}`)}
                  {i.dueDate && i.status === "emise" ? <span className="text-muted"> · {t("dueOn", { date: formatDate(i.dueDate, locale) })}</span> : null}
                </p>
                <p className="mt-1 flex flex-wrap gap-x-4 text-sm">
                  <a className="underline" href={`/api/espace/documents/facture/${i.id}`}>{t("downloadPdf")}</a>
                  {i.status === "emise" ? <Link className="font-semibold underline" href={`/${locale}/espace/factures/${i.id}`}>{t("pay")}</Link> : null}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="documents" className="mt-10">
        <h2 id="documents" className="text-2xl font-semibold">{t("documents")}</h2>
        <ul className="mt-3 space-y-1 text-sm">
          {data.quotes.map((q) => (
            <li key={q.id}><a className="underline" href={`/api/espace/documents/devis/${q.id}`}>{t("quoteDoc", { number: q.number })}</a></li>
          ))}
          {data.projects.filter((p) => p.contractId).map((p) => (
            <li key={p.id}><a className="underline" href={`/api/espace/documents/contrat/${p.contractId}`}>{t("contractDoc", { reference: p.reference })}</a></li>
          ))}
        </ul>
        {data.quotes.length === 0 && data.projects.length === 0 ? <p className="text-sm text-muted">{t("noDocuments")}</p> : null}
      </section>
    </div>
  );
}
