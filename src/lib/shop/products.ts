import { z } from "zod";
import { SECTORS } from "@/lib/commercial/order";

/**
 * Version des conditions de vente des produits numériques acceptées à l'achat. Le texte détaillé (remboursement,
 * licence d'usage) est un brouillon `TODO_CONTENU` à faire valider juridiquement : la vente en ligne reste donc
 * fermée tant que le propriétaire ne l'a pas décidé (site_settings.orderingEnabled).
 */
export const SHOP_TERMS_VERSION = "boutique-1";

/** Un lien de téléchargement vit 30 jours, avec 5 téléchargements par fichier, et se renouvelle 3 fois au plus. */
export const GRANT_VALID_DAYS = 30;
export const GRANT_DOWNLOADS_PER_FILE = 5;
export const GRANT_MAX_RENEWALS = 3;
export const PRODUCT_CART_MAX = 8;
export const SIGNUP_MAX_PER_HOUR = 10;
export const SIGNUP_LINK_VALID_MS = 7 * 24 * 3600_000;
export const SIGNUP_RESEND_AFTER_MS = 60_000;

export const PRODUCT_LANGUAGES = ["fr", "en", "mg"] as const;
export type ProductLanguage = (typeof PRODUCT_LANGUAGES)[number];

export interface ProductFile {
  /** Chemin dans le bucket privé `products` (jamais une URL). */
  path: string;
  name: string;
  size: number;
}

/** Lit la colonne `files` (jsonb) en écartant toute entrée mal formée. */
export function parseFiles(value: unknown): ProductFile[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((f) => {
    if (!f || typeof f !== "object") return [];
    const o = f as Record<string, unknown>;
    if (typeof o.path !== "string" || o.path === "" || o.path.includes("..")) return [];
    return [{ path: o.path, name: typeof o.name === "string" && o.name ? o.name : "fichier", size: typeof o.size === "number" ? o.size : 0 }];
  });
}

/** Nombre de téléchargements autorisés : 5 par fichier, jamais plus de 200 en tout. */
export const maxDownloadsFor = (fileCount: number) => Math.min(200, Math.max(1, fileCount) * GRANT_DOWNLOADS_PER_FILE);

export const grantExpiry = (from: Date) => new Date(from.getTime() + GRANT_VALID_DAYS * 24 * 3600_000);

export type GrantState = "ok" | "expired" | "exhausted";

export function grantState(g: { expires_at: string; used: number; max_downloads: number }, now: Date): GrantState {
  if (new Date(g.expires_at).getTime() <= now.getTime()) return "expired";
  if (g.used >= g.max_downloads) return "exhausted";
  return "ok";
}

const origin = (base: string) => base.replace(/\/$/, "");

/** Page de téléchargement d'un droit (lien reçu par e-mail) : l'identifiant ne suffit pas, le jeton est exigé. */
export const grantPageUrl = (base: string, locale: string, grantId: string, token: string) =>
  `${origin(base)}/${locale}/boutique/telechargement/${encodeURIComponent(grantId)}?t=${encodeURIComponent(token)}`;

export const grantFileUrl = (base: string, grantId: string, token: string, index: number) =>
  `${origin(base)}/api/boutique/telechargement/${encodeURIComponent(grantId)}?t=${encodeURIComponent(token)}&f=${index}`;

export const signupConfirmUrl = (base: string, locale: string, token: string) =>
  `${origin(base)}/${locale}/boutique/confirmer?t=${encodeURIComponent(token)}`;

// ---------------------------------------------------------------------------
// Panier de produits numériques : prix recalculés côté serveur, une seule unité par produit
// ---------------------------------------------------------------------------

export interface CatalogProduct {
  slug: string;
  kind: "payant" | "gratuit";
  priceMga: number | null;
  active: boolean;
}

export interface PricedProduct {
  slug: string;
  unitCents: number;
}

export type ProductCartError = "empty" | "too_many_lines" | "unknown_product" | "not_payable";

export function priceProducts(
  slugs: string[],
  catalog: CatalogProduct[],
): { ok: true; items: PricedProduct[]; totalCents: number } | { ok: false; error: ProductCartError; slug?: string } {
  const unique = [...new Set(slugs)];
  if (unique.length === 0) return { ok: false, error: "empty" };
  if (unique.length > PRODUCT_CART_MAX) return { ok: false, error: "too_many_lines" };
  const items: PricedProduct[] = [];
  for (const slug of unique) {
    const p = catalog.find((c) => c.slug === slug);
    if (!p || !p.active) return { ok: false, error: "unknown_product", slug };
    if (p.kind !== "payant" || p.priceMga === null || p.priceMga < 1) return { ok: false, error: "not_payable", slug };
    items.push({ slug, unitCents: p.priceMga * 100 });
  }
  return { ok: true, items, totalCents: items.reduce((s, i) => s + i.unitCents, 0) };
}

// ---------------------------------------------------------------------------
// Entrées de formulaire
// ---------------------------------------------------------------------------

export const SLUG_PATTERN = /^[a-z0-9-]{2,60}$/;

/** Inscription à une ressource gratuite : e-mail + consentement explicite (double consentement par e-mail). */
export const signupSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email("email_invalid")),
  slug: z.string().regex(SLUG_PATTERN, "product_invalid"),
  locale: z.enum(["fr", "en", "mg"]),
  consent: z.literal(true, "consent_required"),
});
export type SignupInput = z.infer<typeof signupSchema>;

/** Commande de produits numériques seuls : pas de cadrage, pas de contrat, seulement l'identité et les conditions. */
export const productOrderSchema = z.object({
  client: z.object({
    name: z.string().trim().min(2, "name_required").max(120),
    email: z.string().trim().toLowerCase().max(254).pipe(z.email("email_invalid")),
    phone: z.string().trim().max(40).default(""),
    country: z.string().trim().max(80).default(""),
  }),
  locale: z.enum(["fr", "en", "mg"]),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "key_invalid"),
  acceptTerms: z.literal(true, "terms_required"),
  signerName: z.string().trim().min(2, "name_required").max(120),
});
export type ProductOrderInput = z.infer<typeof productOrderSchema>;

const label = (max: number) => z.string().trim().max(max);

/** Fiche produit modifiable dans l'administration : prix en Ariary entiers, titres et descriptions par langue. */
export const productAdminSchema = z
  .object({
    slug: z.string().trim().regex(SLUG_PATTERN, "slug_invalid"),
    kind: z.enum(["payant", "gratuit"]),
    title: z.object({ fr: label(160).min(2, "title_required"), en: label(160), mg: label(160) }),
    description: z.object({ fr: label(4000), en: label(4000), mg: label(4000) }),
    sectors: z.array(z.enum(SECTORS)).max(SECTORS.length),
    languages: z.array(z.enum(PRODUCT_LANGUAGES)).min(1, "language_required"),
    priceMga: z.number().int().min(1, "price_invalid").max(100_000_000).nullable(),
    priceEurCents: z.number().int().min(0).max(100_000_000).nullable(),
    active: z.boolean(),
  })
  .superRefine((p, ctx) => {
    if (p.kind === "payant" && p.priceMga === null) ctx.addIssue({ code: "custom", path: ["priceMga"], message: "price_required" });
  });
export type ProductAdminInput = z.infer<typeof productAdminSchema>;
