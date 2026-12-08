import { intlLocale, isLocale } from "@/i18n/routing";

/** Les nombres suivent l'usage local : séparateur espace en français et en malagasy (Ariary), virgule en anglais. */
const numberTag = { fr: "fr-FR", en: "en-GB", mg: "fr-FR" } as const;

function nf(locale: string, options?: Intl.NumberFormatOptions) {
  const tag = isLocale(locale) ? numberTag[locale] : "fr-FR";
  try {
    return new Intl.NumberFormat(tag, options);
  } catch {
    return new Intl.NumberFormat("fr-FR", options);
  }
}

/** Montant en Ariary (monnaie par défaut), formaté selon la langue. */
export function formatPrice(amountMga: number, locale: string): string {
  return `${nf(locale, { maximumFractionDigits: 0 }).format(amountMga).replace(/[  ]/g, " ")} Ar`;
}

/**
 * Équivalent en euros, affiché en option. Le taux (EUR pour 1 Ar... saisi comme
 * « Ar par euro ») vient de site_settings, jamais du code. Renvoie null sans taux valide.
 */
export function formatEur(amountMga: number, arPerEur: number | null | undefined, locale: string): string | null {
  if (!arPerEur || !Number.isFinite(arPerEur) || arPerEur <= 0) return null;
  const eur = Math.round(amountMga / arPerEur);
  return `${nf(locale, { maximumFractionDigits: 0 }).format(eur).replace(/[  ]/g, " ")} €`;
}

export function formatDate(value: string | Date, locale: string): string {
  const tag = isLocale(locale) ? intlLocale[locale] : "fr-FR";
  const d = typeof value === "string" ? new Date(value) : value;
  try {
    return new Intl.DateTimeFormat(tag, { dateStyle: "long", timeZone: "Indian/Antananarivo" }).format(d);
  } catch {
    return new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Indian/Antananarivo" }).format(d);
  }
}
