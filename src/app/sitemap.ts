import type { MetadataRoute } from "next";
import { offers, site } from "@/config/site";
import { routing } from "@/i18n/routing";

const pages = ["", "/offres", "/realisations", "/a-propos", "/contact", "/mentions-legales", "/confidentialite"];

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = [...pages, ...offers.map((o) => `/offres/${o.slug}`)];
  return paths.flatMap((p) =>
    routing.locales.map((l) => ({
      url: `${site.url}/${l}${p}`,
      alternates: {
        languages: Object.fromEntries(routing.locales.map((x) => [x, `${site.url}/${x}${p}`])),
      },
    })),
  );
}
