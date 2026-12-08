/** Montant en Ariary, formaté selon la langue. */
export function formatPrice(amountMga: number, locale: string): string {
  const n = new Intl.NumberFormat(locale === "en" ? "en-GB" : "fr-FR", { maximumFractionDigits: 0 })
    .format(amountMga)
    .replace(/ | /g, " ");
  return `${n} Ar`;
}
