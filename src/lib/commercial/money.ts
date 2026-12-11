/**
 * Montants : toujours des ENTIERS en unité mineure (x100), y compris pour l'Ariary, jamais de flottants.
 * 500 000 Ar = 50 000 000. Les arrondis reproduisent ceux de la base (round() de numeric, demi vers le haut).
 */
export const CURRENCIES = ["MGA", "EUR"] as const;
export type Currency = (typeof CURRENCIES)[number];

export function isCurrency(v: unknown): v is Currency {
  return v === "MGA" || v === "EUR";
}

/** Montant saisi (unités principales) vers l'unité mineure. Refuse NaN, infini et négatifs. */
export function toMinor(amount: number): number {
  if (!Number.isFinite(amount) || amount < 0) throw new RangeError("montant invalide");
  return Math.round(amount * 100);
}

/** Total d'une ligne : qty (au plus 2 décimales) x prix unitaire, arrondi à l'unité mineure. */
export function lineTotal(qty: number, unitCents: number): number {
  if (!Number.isFinite(qty) || qty <= 0) throw new RangeError("quantité invalide");
  if (!Number.isInteger(unitCents) || unitCents < 0) throw new RangeError("prix unitaire invalide");
  return Math.round((Math.round(qty * 100) * unitCents) / 100);
}

export function sumLines(lines: { qty: number; unitCents: number }[]): number {
  return lines.reduce((s, l) => s + lineTotal(l.qty, l.unitCents), 0);
}

/** Acompte = pourcentage du total, arrondi à l'unité mineure. */
export function depositCents(totalCents: number, percent: number): number {
  if (!Number.isInteger(totalCents) || totalCents < 0) throw new RangeError("total invalide");
  if (!Number.isInteger(percent) || percent < 0 || percent > 100) throw new RangeError("pourcentage invalide");
  return Math.round((totalCents * percent) / 100);
}

export function balanceCents(totalCents: number, percent: number): number {
  return totalCents - depositCents(totalCents, percent);
}

const tags = { fr: "fr-FR", en: "en-GB", mg: "fr-FR" } as const;

/** Affichage localisé : « 500 000 Ar » ou « 1 200,50 € » (espaces insécables normalisées). */
export function formatMoney(cents: number, currency: Currency, locale: string): string {
  const tag = (tags as Record<string, string>)[locale] ?? "fr-FR";
  const major = cents / 100;
  if (currency === "MGA") {
    return `${new Intl.NumberFormat(tag, { maximumFractionDigits: 0 }).format(Math.round(major)).replace(/[  ]/g, " ")} Ar`;
  }
  return new Intl.NumberFormat(tag, { style: "currency", currency: "EUR" })
    .format(major)
    .replace(/[  ]/g, " ");
}
