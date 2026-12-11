/**
 * Réglages de marque et de contenu. Aucune donnée personnelle en dur :
 * les contacts viennent des variables d'environnement.
 * Les prix sont des HYPOTHÈSES modifiables (à terme depuis l'admin / site_settings).
 */
export const TODO = "[À COMPLÉTER]";

/** Règle métier centrale : délai maximal de livraison (jours calendaires) par lot. */
export const DELIVERY_MAX_DAYS = 5;

export const site = {
  name: "AFLEC",
  fullName: "Agriculture, Fisheries, Livestock & Environment Consulting",
  founder: "Tonie Sedrique MILATSARA",
  city: "Antsiranana, Madagascar",
  url:
    process.env.NEXT_PUBLIC_SITE_URL ||
    (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : "http://localhost:3000"),
  contactEmail: process.env.NEXT_PUBLIC_CONTACT_EMAIL || "",
  contactPhone: process.env.NEXT_PUBLIC_CONTACT_PHONE || "",
  /** Délai de réponse annoncé (heures) : à confirmer par le propriétaire. */
  replyDelayHours: 48,
  /** Prix visibles par défaut (modèle boutique). */
  showPrices: true,
  currency: "Ar",
  legal: {
    owner: TODO,
    nif: TODO,
    stat: TODO,
    address: TODO,
    host: "Vercel Inc.",
  },
} as const;

export type OfferSlug =
  | "diagnostic"
  | "tableau-de-bord"
  | "pack-meal"
  | "etude"
  | "site-impact"
  | "abonnement";

export interface Offer {
  slug: OfferSlug;
  /** valeur de leads.service */
  leadService: string;
  priceMga: number;
  /** true = tarif mensuel */
  monthly?: boolean;
  /** délai par lot, toujours <= DELIVERY_MAX_DAYS */
  deliveryDays: number;
  /** vendu par lots de 5 jours maximum */
  byLots: boolean;
  /** Forfait vendable au panier (sans devis) : un seul lot de 5 jours. La commande reste fermée tant que orderingEnabled est faux. */
  orderable: boolean;
}

export const offers: Offer[] = [
  { slug: "diagnostic", leadService: "diagnostic", priceMga: 500_000, deliveryDays: 5, byLots: false, orderable: true },
  { slug: "tableau-de-bord", leadService: "tableau_de_bord", priceMga: 1_500_000, deliveryDays: 5, byLots: false, orderable: true },
  { slug: "pack-meal", leadService: "meal", priceMga: 4_000_000, deliveryDays: 5, byLots: true, orderable: false },
  { slug: "etude", leadService: "etude", priceMga: 3_000_000, deliveryDays: 5, byLots: true, orderable: false },
  { slug: "site-impact", leadService: "site", priceMga: 2_000_000, deliveryDays: 5, byLots: false, orderable: true },
  { slug: "abonnement", leadService: "abonnement", priceMga: 150_000, monthly: true, deliveryDays: 5, byLots: false, orderable: false },
];

export function getOffer(slug: string): Offer | undefined {
  return offers.find((o) => o.slug === slug);
}

export const sectors = ["agriculture", "peche", "elevage", "environnement", "autre"] as const;
export const leadServices = ["diagnostic", "tableau_de_bord", "meal", "etude", "site", "abonnement", "autre"] as const;
