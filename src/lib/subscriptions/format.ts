import { intlLocale, isLocale } from "@/i18n/routing";

/** « mars 2027 » : mois et année d'une date AAAA-MM-JJ (période de rapport), selon la langue. */
export function formatPeriodLabel(date: string, locale: string): string {
  const tag = isLocale(locale) ? intlLocale[locale] : "fr-FR";
  const d = new Date(`${date}T12:00:00Z`);
  try {
    return new Intl.DateTimeFormat(tag, { month: "long", year: "numeric", timeZone: "UTC" }).format(d);
  } catch {
    return new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(d);
  }
}

/** Texte d'une valeur jsonb traduite {fr,en,mg}, avec repli sur le français. */
export function pickText(value: unknown, locale: string): string {
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    const v = o[locale] ?? o.fr;
    if (typeof v === "string") return v;
  }
  return "";
}

/** Liste de textes d'une valeur jsonb {fr:[...],en:[...],mg:[...]}, avec repli sur le français. */
export function pickList(value: unknown, locale: string): string[] {
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    const v = Array.isArray(o[locale]) && (o[locale] as unknown[]).length > 0 ? o[locale] : o.fr;
    if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string");
  }
  return [];
}
