import type { MetadataRoute } from "next";
import { offers, site } from "@/config/site";
import { routing } from "@/i18n/routing";
import { availableLocales, listPublishedPosts } from "@/lib/posts";
import { languageAlternates } from "@/lib/seo";
import { listActiveProductSlugs } from "@/lib/shop/server/catalog";

/** Les pages de la newsletter (confirmation, désinscription) sont volontairement absentes. */
const pages = [
  "",
  "/offres",
  "/abonnement",
  "/boutique",
  "/methode",
  "/secteurs",
  "/realisations",
  "/ressources",
  "/faq",
  "/a-propos",
  "/contact",
  "/mentions-legales",
  "/confidentialite",
  "/cgv",
];

const absolute = (languages: Record<string, string>) =>
  Object.fromEntries(Object.entries(languages).map(([k, v]) => [k, `${site.url}${v}`]));

/** Régénéré toutes les heures pour inclure les nouveaux articles. */
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const fixed = [...pages, ...offers.map((o) => `/offres/${o.slug}`)].flatMap((p) =>
    routing.locales.map((l) => ({
      url: `${site.url}/${l}${p}`,
      alternates: { languages: absolute(languageAlternates(p)) },
    })),
  );

  // Produits numériques actifs : le produit de démonstration (masqué) n'y figure jamais.
  const products = await listActiveProductSlugs();
  const shop = products.flatMap((slug) =>
    routing.locales.map((l) => ({
      url: `${site.url}/${l}/boutique/${slug}`,
      alternates: { languages: absolute(languageAlternates(`/boutique/${slug}`)) },
    })),
  );

  const posts = await listPublishedPosts();
  const articles = posts.flatMap((post) => {
    const path = `/ressources/${post.slug}`;
    const translated = availableLocales(post.body).filter((l) => availableLocales(post.title).includes(l));
    const languages = absolute(languageAlternates(path, translated));
    // Seules les langues réellement traduites sont listées (le repli sur le français n'est pas indexé).
    return translated.map((l) => ({
      url: `${site.url}/${l}${path}`,
      lastModified: post.published_at ?? undefined,
      alternates: { languages },
    }));
  });

  return [...fixed, ...shop, ...articles];
}
