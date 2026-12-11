import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale } from "@/lib/seo";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/commercial/money";
import { prepareOrder } from "@/lib/commercial/server/orders";
import { OrderForm } from "@/components/OrderForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function OrderPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: rawLocale } = await params;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  const [t, tc, tn] = await Promise.all([
    getTranslations({ locale, namespace: "order" }),
    getTranslations({ locale, namespace: "cart" }),
    getTranslations({ locale, namespace: "offers" }),
  ]);
  const order = await prepareOrder();

  if (!order.settings.orderingEnabled) {
    return (
      <div className="max-w-xl">
        <h1 className="text-3xl font-bold">{tc("closedTitle")}</h1>
        <p className="mt-3 text-muted">{tc("closed")}</p>
        <p className="mt-6">
          <Link href={`/${locale}/contact`} className="inline-block rounded bg-ink px-5 py-3 font-semibold text-paper">{tc("quote")}</Link>
        </p>
      </div>
    );
  }
  if (!order.summary) {
    return (
      <div className="max-w-xl">
        <h1 className="text-3xl font-bold">{tc("title")}</h1>
        <p className="mt-3 text-muted">{tc("empty")}</p>
        <p className="mt-6">
          <Link href={`/${locale}/offres`} className="inline-block rounded bg-ink px-5 py-3 font-semibold text-paper">{tc("browse")}</Link>
        </p>
      </div>
    );
  }

  const s = order.summary;
  return (
    <div className="max-w-3xl">
      <h1 className="text-3xl font-bold">{t("title")}</h1>
      <p className="mt-2 text-muted">{t("intro")}</p>

      <section aria-labelledby="recap" className="mt-6 rounded border border-line bg-white p-4">
        <h2 id="recap" className="text-xl font-semibold">{t("summary")}</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {order.items.map((i, idx) => (
            <li key={i.code}>
              {tn(`${i.code}.name`)} × {i.qty} · {formatMoney(i.lineCents, "MGA", locale)}
              <br />
              <span className="text-muted">{t("lotDue", { no: idx + 1, date: formatDate(s.deadlines[idx], locale) })}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 font-semibold">{t("total", { amount: formatMoney(s.totalCents, "MGA", locale) })}</p>
        <p>{t("deposit", { percent: s.depositPercent, amount: formatMoney(s.depositCents, "MGA", locale) })}</p>
        <p>{t("balance", { amount: formatMoney(s.balanceCents, "MGA", locale) })}</p>
        <p className="mt-2 text-sm text-muted">{t("deadline", { date: formatDate(s.finalDeadline, locale) })}</p>
        <p className="mt-2 text-sm"><Link className="underline" href={`/${locale}/panier`}>{t("backToCart")}</Link></p>
      </section>

      <div className="mt-8">
        <OrderForm idempotencyKey={order.idempotencyKey} expectedTotal={s.totalCents} />
      </div>
    </div>
  );
}
