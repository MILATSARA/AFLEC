import { SECTORS } from "@/lib/commercial/order";

// Catalogue unifié : forfaits de services, produits numériques et formule d'abonnement s'affichent ensemble,
// mais chacun garde son propre parcours d'achat.

export const ITEM_TYPES = ["forfait", "produit", "abonnement"] as const;
export type ItemType = (typeof ITEM_TYPES)[number];
export const SORTS = ["defaut", "prix-asc", "prix-desc", "nom"] as const;
export type Sort = (typeof SORTS)[number];
export type Sector = (typeof SECTORS)[number];

export interface CatalogEntry {
  type: ItemType;
  slug: string;
  title: string;
  summary: string;
  priceMga: number | null;
  /** Vide = concerne tous les secteurs. */
  sectors: string[];
  /** « payant » ou « gratuit » pour un produit, sinon null. */
  kind: string | null;
  languages: string[];
  deliveryDays: number | null;
  /** Durée de facturation d'une formule d'abonnement (mois, trimestre, an), sinon null. */
  billingInterval: string | null;
  href: string;
}

export interface CatalogFilters {
  type: ItemType | null;
  sector: Sector | null;
  q: string;
  sort: Sort;
}

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Filtres lus dans l'URL ; toute valeur inconnue est ignorée. */
export function parseFilters(sp: Params): CatalogFilters {
  const type = first(sp.type);
  const sector = first(sp.secteur);
  const sort = first(sp.tri);
  return {
    type: (ITEM_TYPES as readonly string[]).includes(type) ? (type as ItemType) : null,
    sector: (SECTORS as readonly string[]).includes(sector) ? (sector as Sector) : null,
    q: first(sp.q).trim().slice(0, 80),
    sort: (SORTS as readonly string[]).includes(sort) ? (sort as Sort) : "defaut",
  };
}

/** Minuscules sans accents, pour une recherche tolérante. */
export const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const TYPE_ORDER: Record<ItemType, number> = { forfait: 0, produit: 1, abonnement: 2 };

export function applyFilters(entries: CatalogEntry[], f: CatalogFilters): CatalogEntry[] {
  const q = fold(f.q);
  const out = entries.filter((e) => {
    if (f.type && e.type !== f.type) return false;
    if (f.sector && e.sectors.length > 0 && !e.sectors.includes(f.sector)) return false;
    if (q && !fold(`${e.title} ${e.summary}`).includes(q)) return false;
    return true;
  });
  const byName = (a: CatalogEntry, b: CatalogEntry) => a.title.localeCompare(b.title, "fr");
  // Les articles sans prix (sur devis) passent toujours après les articles chiffrés.
  const price = (e: CatalogEntry, dir: 1 | -1) => (e.priceMga === null ? Number.POSITIVE_INFINITY : e.priceMga * dir);
  switch (f.sort) {
    case "prix-asc":
      return out.sort((a, b) => price(a, 1) - price(b, 1) || byName(a, b));
    case "prix-desc":
      return out.sort((a, b) => (a.priceMga === null ? 1 : 0) - (b.priceMga === null ? 1 : 0) || (b.priceMga ?? 0) - (a.priceMga ?? 0) || byName(a, b));
    case "nom":
      return out.sort(byName);
    default:
      return out.sort((a, b) => TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || byName(a, b));
  }
}

/** Adresse de la fiche selon le type : chaque type garde son propre parcours d'achat. */
export function entryHref(locale: string, type: ItemType, slug: string): string {
  if (type === "produit") return `/${locale}/boutique/${slug}`;
  if (type === "abonnement") return `/${locale}/abonnement`;
  return `/${locale}/offres/${slug}`;
}
