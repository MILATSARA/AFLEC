import fr from "../../messages/fr.json";
import en from "../../messages/en.json";
import mg from "../../messages/mg.json";
import { isLocale, type Locale } from "@/i18n/routing";

const catalogs: Record<Locale, unknown> = { fr, en, mg };

function lookup(tree: unknown, path: string[]): unknown {
  let cur: unknown = tree;
  for (const p of path) {
    if (cur && typeof cur === "object" && p in (cur as Record<string, unknown>)) cur = (cur as Record<string, unknown>)[p];
    else return undefined;
  }
  return cur;
}

export type Translate = (key: string, values?: Record<string, string | number>) => string;

/**
 * Traducteur serveur sans contexte de requête (PDF, e-mails, gabarit de contrat).
 * Repli sur le français, puis sur la clé elle-même (visible, donc repérée par les tests).
 * Gère les variables {nom} ; pas de pluriels ICU dans ces messages.
 */
export function translator(locale: string, namespace: string): Translate {
  const l: Locale = isLocale(locale) ? locale : "fr";
  return (key, values) => {
    const path = `${namespace}.${key}`.split(".");
    let raw = lookup(catalogs[l], path);
    if (typeof raw !== "string") raw = lookup(catalogs.fr, path);
    if (typeof raw !== "string") return `${namespace}.${key}`;
    return raw.replace(/\{(\w+)\}/g, (m, name: string) => (values && name in values ? String(values[name]) : m));
  };
}

/** Texte d'un champ jsonb {fr, en, mg} avec repli sur le français puis sur la première valeur disponible. */
export function pickLabel(value: unknown, locale: string): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    for (const k of [locale, "fr", ...Object.keys(o)]) {
      const v = o[k];
      if (typeof v === "string" && v.trim()) return v;
    }
  }
  return "";
}
