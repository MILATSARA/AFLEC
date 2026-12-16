import { describe, expect, it } from "vitest";
import {
  GRANT_DOWNLOADS_PER_FILE,
  GRANT_VALID_DAYS,
  grantExpiry,
  grantFileUrl,
  grantPageUrl,
  grantState,
  maxDownloadsFor,
  parseFiles,
  PRODUCT_CART_MAX,
  priceProducts,
  productAdminSchema,
  productOrderSchema,
  signupConfirmUrl,
  signupSchema,
  type CatalogProduct,
} from "@/lib/shop/products";
import { applyFilters, entryHref, fold, parseFilters, type CatalogEntry } from "@/lib/shop/catalog";

const catalog: CatalogProduct[] = [
  { slug: "modele-a", kind: "payant", priceMga: 20_000, active: true },
  { slug: "modele-b", kind: "payant", priceMga: 5_000, active: true },
  { slug: "guide", kind: "gratuit", priceMga: null, active: true },
  { slug: "masque", kind: "payant", priceMga: 1_000, active: false },
];

describe("priceProducts : le prix vient du catalogue, jamais du navigateur", () => {
  it("chiffre en unité mineure (x100) et fusionne les doublons", () => {
    const r = priceProducts(["modele-a", "modele-b", "modele-a"], catalog);
    expect(r).toEqual({
      ok: true,
      items: [
        { slug: "modele-a", unitCents: 2_000_000 },
        { slug: "modele-b", unitCents: 500_000 },
      ],
      totalCents: 2_500_000,
    });
  });
  it("refuse un panier vide, un produit inconnu, masqué, gratuit ou trop nombreux", () => {
    expect(priceProducts([], catalog)).toEqual({ ok: false, error: "empty" });
    expect(priceProducts(["inconnu"], catalog)).toMatchObject({ ok: false, error: "unknown_product" });
    expect(priceProducts(["masque"], catalog)).toMatchObject({ ok: false, error: "unknown_product" });
    expect(priceProducts(["guide"], catalog)).toMatchObject({ ok: false, error: "not_payable" });
    const many = Array.from({ length: PRODUCT_CART_MAX + 1 }, (_, i) => `p${i}`);
    expect(priceProducts(many, catalog)).toMatchObject({ ok: false, error: "too_many_lines" });
  });
  it("refuse un produit payant sans prix valide", () => {
    expect(priceProducts(["x"], [{ slug: "x", kind: "payant", priceMga: null, active: true }])).toMatchObject({ ok: false, error: "not_payable" });
    expect(priceProducts(["x"], [{ slug: "x", kind: "payant", priceMga: 0, active: true }])).toMatchObject({ ok: false, error: "not_payable" });
  });
});

describe("fichiers et droits de téléchargement", () => {
  it("ne garde que les fichiers bien formés, sans remontée de dossier", () => {
    expect(
      parseFiles([
        { path: "a/b.xlsx", name: "b.xlsx", size: 12 },
        { path: "../secret", name: "x", size: 1 },
        { path: "", name: "vide" },
        { name: "sans chemin" },
        "texte",
        null,
        { path: "c/d.pdf" },
      ]),
    ).toEqual([
      { path: "a/b.xlsx", name: "b.xlsx", size: 12 },
      { path: "c/d.pdf", name: "fichier", size: 0 },
    ]);
    expect(parseFiles(null)).toEqual([]);
    expect(parseFiles({ path: "a" })).toEqual([]);
  });
  it("5 téléchargements par fichier, 200 au plus, au moins 1 fichier compté", () => {
    expect(maxDownloadsFor(1)).toBe(GRANT_DOWNLOADS_PER_FILE);
    expect(maxDownloadsFor(3)).toBe(15);
    expect(maxDownloadsFor(0)).toBe(GRANT_DOWNLOADS_PER_FILE);
    expect(maxDownloadsFor(500)).toBe(200);
  });
  it("un droit vit 30 jours", () => {
    const from = new Date("2026-01-10T08:00:00Z");
    expect(grantExpiry(from).getTime() - from.getTime()).toBe(GRANT_VALID_DAYS * 24 * 3600_000);
  });
  it("état d'un droit : valide, expiré (même instant compris) ou épuisé", () => {
    const now = new Date("2026-02-01T00:00:00Z");
    const g = (expires: string, used: number, max = 3) => ({ expires_at: expires, used, max_downloads: max });
    expect(grantState(g("2026-02-02T00:00:00Z", 0), now)).toBe("ok");
    expect(grantState(g("2026-02-02T00:00:00Z", 2), now)).toBe("ok");
    expect(grantState(g("2026-02-02T00:00:00Z", 3), now)).toBe("exhausted");
    expect(grantState(g("2026-02-01T00:00:00Z", 0), now)).toBe("expired");
    expect(grantState(g("2026-01-31T00:00:00Z", 3), now)).toBe("expired");
  });
  it("les liens encodent l'identifiant et le jeton", () => {
    expect(grantPageUrl("https://x.test/", "fr", "id-1", "a b")).toBe("https://x.test/fr/boutique/telechargement/id-1?t=a%20b");
    expect(grantFileUrl("https://x.test", "id-1", "tok", 2)).toBe("https://x.test/api/boutique/telechargement/id-1?t=tok&f=2");
    expect(grantPageUrl("", "en", "id-1", "tok")).toBe("/en/boutique/telechargement/id-1?t=tok");
    expect(signupConfirmUrl("https://x.test", "mg", "tok+/")).toBe("https://x.test/mg/boutique/confirmer?t=tok%2B%2F");
  });
});

describe("formulaires", () => {
  it("inscription : e-mail normalisé, consentement obligatoire, produit au bon format", () => {
    const ok = signupSchema.safeParse({ email: "  Lead@Example.TEST ", slug: "guide", locale: "fr", consent: true });
    expect(ok.success && ok.data.email).toBe("lead@example.test");
    expect(signupSchema.safeParse({ email: "lead@example.test", slug: "guide", locale: "fr", consent: false }).success).toBe(false);
    expect(signupSchema.safeParse({ email: "pas-un-mail", slug: "guide", locale: "fr", consent: true }).success).toBe(false);
    expect(signupSchema.safeParse({ email: "a@example.test", slug: "../x", locale: "fr", consent: true }).success).toBe(false);
    expect(signupSchema.safeParse({ email: "a@example.test", slug: "guide", locale: "de", consent: true }).success).toBe(false);
  });
  it("commande de produits : nom, e-mail, conditions et clé d'idempotence", () => {
    const base = {
      client: { name: "Ana Rakoto", email: "ana@example.test" },
      locale: "fr",
      idempotencyKey: "abcdefghijklmnop1234",
      acceptTerms: true,
      signerName: "Ana Rakoto",
    };
    expect(productOrderSchema.safeParse(base).success).toBe(true);
    expect(productOrderSchema.safeParse({ ...base, acceptTerms: false }).success).toBe(false);
    expect(productOrderSchema.safeParse({ ...base, idempotencyKey: "court" }).success).toBe(false);
    expect(productOrderSchema.safeParse({ ...base, client: { ...base.client, name: "A" } }).success).toBe(false);
    expect(productOrderSchema.safeParse({ ...base, signerName: "" }).success).toBe(false);
  });
  it("fiche produit admin : un produit payant exige un prix entier, les langues sont obligatoires", () => {
    const base = {
      slug: "modele-meal",
      kind: "payant",
      title: { fr: "Modèle MEAL", en: "", mg: "" },
      description: { fr: "", en: "", mg: "" },
      sectors: [],
      languages: ["fr"],
      priceMga: 20_000,
      priceEurCents: null,
      active: false,
    };
    expect(productAdminSchema.safeParse(base).success).toBe(true);
    expect(productAdminSchema.safeParse({ ...base, priceMga: null }).success).toBe(false);
    expect(productAdminSchema.safeParse({ ...base, priceMga: 0 }).success).toBe(false);
    expect(productAdminSchema.safeParse({ ...base, priceMga: 10.5 }).success).toBe(false);
    expect(productAdminSchema.safeParse({ ...base, languages: [] }).success).toBe(false);
    expect(productAdminSchema.safeParse({ ...base, sectors: ["mines"] }).success).toBe(false);
    expect(productAdminSchema.safeParse({ ...base, slug: "Mauvais Code" }).success).toBe(false);
    expect(productAdminSchema.safeParse({ ...base, kind: "gratuit", priceMga: null }).success).toBe(true);
  });
});

const entries: CatalogEntry[] = [
  { type: "forfait", slug: "diagnostic", title: "Diagnostic Data", summary: "Un audit de vos données", priceMga: 500_000, sectors: [], kind: null, languages: [], deliveryDays: 5, billingInterval: null, href: "/fr/offres/diagnostic" },
  { type: "forfait", slug: "etude", title: "Étude économétrique", summary: "Enquête et analyse", priceMga: 3_000_000, sectors: ["agriculture"], kind: null, languages: [], deliveryDays: 5, billingInterval: null, href: "/fr/offres/etude" },
  { type: "produit", slug: "modele-a", title: "Modèle Excel", summary: "Suivi de campagne", priceMga: 20_000, sectors: ["peche"], kind: "payant", languages: ["fr"], deliveryDays: null, billingInterval: null, href: "/fr/boutique/modele-a" },
  { type: "produit", slug: "guide", title: "Guide gratuit", summary: "Bonnes pratiques", priceMga: null, sectors: [], kind: "gratuit", languages: ["fr", "en"], deliveryDays: null, billingInterval: null, href: "/fr/boutique/guide" },
  { type: "abonnement", slug: "suivi-mensuel", title: "AFLEC Suivi", summary: "Suivi mensuel", priceMga: 150_000, sectors: [], kind: null, languages: [], deliveryDays: null, billingInterval: "mois", href: "/fr/abonnement" },
];
const base = { type: null, sector: null, q: "", sort: "defaut" } as const;
const slugs = (list: CatalogEntry[]) => list.map((e) => e.slug);

describe("catalogue unifié : filtres, tri, recherche", () => {
  it("lit les filtres de l'URL et ignore les valeurs inconnues", () => {
    expect(parseFilters({ type: "produit", secteur: "peche", tri: "prix-asc", q: " excel " })).toEqual({ type: "produit", sector: "peche", sort: "prix-asc", q: "excel" });
    expect(parseFilters({ type: "x", secteur: "mines", tri: "hasard" })).toEqual({ type: null, sector: null, sort: "defaut", q: "" });
    expect(parseFilters({ type: ["forfait", "produit"] }).type).toBe("forfait");
    expect(parseFilters({ q: "x".repeat(200) }).q).toHaveLength(80);
  });
  it("filtre par type", () => {
    expect(slugs(applyFilters(entries, { ...base, type: "produit" }))).toEqual(["guide", "modele-a"]);
    expect(slugs(applyFilters(entries, { ...base, type: "abonnement" }))).toEqual(["suivi-mensuel"]);
  });
  it("filtre par secteur : un article sans secteur concerne tous les secteurs", () => {
    const peche = slugs(applyFilters(entries, { ...base, sector: "peche" }));
    expect(peche).toContain("modele-a");
    expect(peche).toContain("diagnostic");
    expect(peche).toContain("guide");
    expect(peche).not.toContain("etude");
  });
  it("recherche sans accents ni casse, dans le titre et la description", () => {
    expect(fold("Étude ÉCONOMÉTRIQUE")).toBe("etude econometrique");
    expect(slugs(applyFilters(entries, { ...base, q: "etude" }))).toEqual(["etude"]);
    expect(slugs(applyFilters(entries, { ...base, q: "AUDIT" }))).toEqual(["diagnostic"]);
    expect(applyFilters(entries, { ...base, q: "introuvable" })).toEqual([]);
  });
  it("tri : par type par défaut, prix croissant/décroissant, sans prix toujours en dernier", () => {
    expect(slugs(applyFilters(entries, base))).toEqual(["diagnostic", "etude", "guide", "modele-a", "suivi-mensuel"]);
    expect(slugs(applyFilters(entries, { ...base, sort: "prix-asc" }))).toEqual(["modele-a", "suivi-mensuel", "diagnostic", "etude", "guide"]);
    expect(slugs(applyFilters(entries, { ...base, sort: "prix-desc" }))).toEqual(["etude", "diagnostic", "suivi-mensuel", "modele-a", "guide"]);
    expect(slugs(applyFilters(entries, { ...base, sort: "nom" }))[0]).toBe("suivi-mensuel");
  });
  it("chaque type garde son propre parcours d'achat", () => {
    expect(entryHref("fr", "forfait", "diagnostic")).toBe("/fr/offres/diagnostic");
    expect(entryHref("en", "produit", "guide")).toBe("/en/boutique/guide");
    expect(entryHref("mg", "abonnement", "suivi-mensuel")).toBe("/mg/abonnement");
  });
});
