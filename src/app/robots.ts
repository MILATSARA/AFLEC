import type { MetadataRoute } from "next";
import { site } from "@/config/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api", "/*/devis/", "/*/commande", "/*/panier", "/*/espace", "/*/abonnement/suivi", "/*/abonnement/souscrire", "/*/boutique/confirmer", "/*/boutique/telechargement"] },
    sitemap: `${site.url}/sitemap.xml`,
  };
}
