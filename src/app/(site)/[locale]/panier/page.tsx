import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asLocale } from "@/lib/seo";
import { DELIVERY_MAX_DAYS } from "@/config/site";
import { CART_MAX_QTY } from "@/lib/commercial/order";
import { depositCents, formatMoney } from "@/lib/commercial/money";
import { loadPricedCart } from "@/lib/commercial/server/orders";
import { getSettings } from "@/lib/settings";
import { updateCartAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function CartPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ e?: string; added?: string }>;
}) {
  const { locale: rawLocale } = await params;
  const { e, added } = await searchParams;
  const locale = asLocale(rawLocale);
  setRequestLocale(locale);
  const [t, tn, settings] = await Promise.all([
    getTranslations({ locale, namespace: "cart" }),
    getTranslations({ locale, namespace: "offers" }),
    getSettings(),
  ]);

  if (!settings.orderingEnabled) {
    return (
      <div className="max-w-xl">
        <h1 className="text-3xl font-bold">{t("closedTitle")}</h1>
        <p className="mt-3 text-muted">{t("closed")}</p>
        <p className="mt-6">
          <Link href={`/${locale}/contact`} className="inline-block rounded bg-ink px-5 py-3 font-semibold text-paper">{t("quote")}</Link>
        </p>
      </div>
    );
  }

  const cart = await loadPricedCart();
  const deposit = depositCents(cart.totalCents, settings.depositPercent);
  const notice = e === "rate" ? t("errors.rate") : e === "unavailable" ? t("notOrderable") : e ? t("errors.generic") : cart.removed ? t("unavailable") : null;

  return (
    <div className="max-w-3xl">
      <h1 className="text-3xl font-bold">{t("title")}</h1>
      {added ? <p role="status" className="mt-3 rounded border border-grow bg-white p-3 text-sm">{t("added")}</p> : null}
      {notice ? <p role="alert" className="mt-3 rounded border border-ochre bg-white p-3 text-sm">{notice}</p> : null}

      {cart.items.length === 0 ? (
        <div className="mt-6">
          <p className="text-muted">{t("empty")}</p>
          <p className="mt-4">
            <Link href={`/${locale}/offres`} className="inline-block rounded bg-ink px-5 py-3 font-semibold text-paper">{t("browse")}</Link>
          </p>
        </div>
      ) : (
        <>
          <ul className="mt-6 divide-y divide-line rounded border border-line bg-white">
            {cart.items.map((i) => (
              <li key={i.code} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-semibold">{tn(`${i.code}.name`)}</p>
                  <p className="text-sm text-muted">{formatMoney(i.unitCents, "MGA", locale)} · {t("delay", { days: i.deliveryDays })}</p>
                </div>
                <form action={updateCartAction} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="code" value={i.code} />
                  <input type="hidden" name="locale" value={locale} />
                  <label htmlFor={`qty-${i.code}`} className="text-sm">{t("qty")}</label>
                  <input
                    id={`qty-${i.code}`}
                    name="qty"
                    type="number"
                    min={1}
                    max={CART_MAX_QTY}
                    defaultValue={i.qty}
                    className="min-h-11 w-20 rounded border border-line px-2 py-1"
                  />
                  <button type="submit" name="intent" value="update" className="min-h-11 rounded border border-ink px-3 py-1 text-sm font-semibold">{t("update")}</button>
                  <button type="submit" name="intent" value="remove" className="min-h-11 px-3 py-1 text-sm underline">{t("remove")}</button>
                </form>
                <p className="w-full text-right text-sm">{t("lineTotal")} : <strong>{formatMoney(i.lineCents, "MGA", locale)}</strong></p>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-right text-xl font-bold">{t("total")} : {formatMoney(cart.totalCents, "MGA", locale)}</p>
          <p className="text-right text-muted">{t("deposit", { percent: settings.depositPercent, amount: formatMoney(deposit, "MGA", locale) })}</p>
          <p className="mt-2 text-right text-sm text-muted">{t("delay", { days: DELIVERY_MAX_DAYS })}</p>
          <p className="mt-6 text-right">
            <Link href={`/${locale}/commande`} className="inline-block min-h-11 rounded bg-ink px-6 py-3 font-semibold text-paper">{t("continue")}</Link>
          </p>
        </>
      )}
    </div>
  );
}
