import type { Metadata } from "next";
import { isLocale, routing, type Locale } from "@/i18n/routing";

/** Langue valide à partir d’un paramètre d’URL (repli sur le français). */
export function asLocale(value: string): Locale {
  return isLocale(value) ? value : routing.defaultLocale;
}

export const ogLocale: Record<Locale, string> = { fr: "fr_FR", en: "en_GB", mg: "mg_MG" };

/** hreflang : une entrée par langue, plus x-default (français). `path` commence par « / » ou est vide. */
export function languageAlternates(path: string, locales: readonly Locale[] = routing.locales): Record<string, string> {
  const out: Record<string, string> = Object.fromEntries(locales.map((l) => [l, `/${l}${path}`]));
  if (locales.includes(routing.defaultLocale)) out["x-default"] = `/${routing.defaultLocale}${path}`;
  return out;
}

interface PageMeta {
  locale: Locale;
  path: string;
  title?: string;
  description?: string;
  /** Langues réellement disponibles pour cette page (par défaut : toutes). */
  locales?: readonly Locale[];
  type?: "website" | "article";
  noindex?: boolean;
}

/** Métadonnées d'une page : titre, canonical, hreflang, Open Graph par langue. */
export function pageMetadata({ locale, path, title, description, locales, type = "website", noindex }: PageMeta): Metadata {
  const url = `/${locale}${path}`;
  return {
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    alternates: { canonical: url, languages: languageAlternates(path, locales) },
    openGraph: {
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      url,
      siteName: "AFLEC",
      type,
      locale: ogLocale[locale],
      alternateLocale: routing.locales.filter((l) => l !== locale).map((l) => ogLocale[l]),
      images: [{ url: "/brand/og.png", width: 1200, height: 630, alt: "AFLEC" }],
    },
    ...(noindex ? { robots: { index: false, follow: false } } : {}),
  };
}
