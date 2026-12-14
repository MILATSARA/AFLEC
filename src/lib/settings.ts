import { site } from "@/config/site";
import { createPublicClient } from "@/lib/supabase/public";

export interface SiteSettings {
  showPrices: boolean;
  showEur: boolean;
  /** Ariary pour 1 euro, saisi par l'admin. */
  eurRate: number | null;
  /** Commande en ligne ouverte (fermée tant que les CGV ne sont pas validées par un juriste). */
  orderingEnabled: boolean;
  /** Acompte exigé à la signature, en pourcentage du total. */
  depositPercent: number;
  /** Souscription à l'abonnement AFLEC Suivi ouverte (fermée tant que le propriétaire ne l'a pas décidé). */
  subscriptionEnabled: boolean;
  /** Jours d'essai offerts avant la première facture d'abonnement : 0 = essai désactivé. */
  subscriptionTrialDays: number;
}

export const defaultSettings: SiteSettings = {
  showPrices: site.showPrices,
  showEur: false,
  eurRate: null,
  orderingEnabled: false,
  depositPercent: 50,
  subscriptionEnabled: false,
  subscriptionTrialDays: 0,
};

/** Convertit les lignes de site_settings en objet typé, en ignorant les valeurs invalides. */
export function parseSettings(rows: { key: string; value: unknown }[]): SiteSettings {
  const out: SiteSettings = { ...defaultSettings };
  for (const { key, value } of rows) {
    if (key === "showPrices" && typeof value === "boolean") out.showPrices = value;
    if (key === "showEur" && typeof value === "boolean") out.showEur = value;
    if (key === "orderingEnabled" && typeof value === "boolean") out.orderingEnabled = value;
    if (key === "subscriptionEnabled" && typeof value === "boolean") out.subscriptionEnabled = value;
    if (key === "subscriptionTrialDays" && typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 30) out.subscriptionTrialDays = value;
    if (key === "depositPercent" && typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100) out.depositPercent = value;
    if (key === "eurRate" && typeof value === "number" && value > 0 && Number.isFinite(value)) out.eurRate = value;
  }
  return out;
}

/** Lecture des réglages publics ; repli sur les valeurs par défaut si la base est injoignable. */
export async function getSettings(): Promise<SiteSettings> {
  try {
    const db = createPublicClient();
    if (!db) return defaultSettings;
    const { data, error } = await db.from("site_settings").select("key,value");
    if (error || !data) return defaultSettings;
    return parseSettings(data);
  } catch {
    return defaultSettings;
  }
}
