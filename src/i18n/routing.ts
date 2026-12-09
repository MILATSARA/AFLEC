import { defineRouting } from "next-intl/routing";

/** Ajouter une langue = un fichier messages/<code>.json + une entrée ici. */
export const routing = defineRouting({
  locales: ["fr", "en", "mg"],
  defaultLocale: "fr",
});

export type Locale = (typeof routing.locales)[number];

/** Codes BCP 47 pour Intl et les balises Open Graph. */
export const intlLocale: Record<Locale, string> = { fr: "fr-FR", en: "en-GB", mg: "mg-MG" };

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (routing.locales as readonly string[]).includes(v);
}
