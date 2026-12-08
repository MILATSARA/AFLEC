import { getTranslations } from "next-intl/server";
import { routing, isLocale } from "@/i18n/routing";
import { site } from "@/config/site";
import { listPublishedPosts, pickLocalized, xmlEscape } from "@/lib/posts";

export const revalidate = 3600;

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

/** Flux RSS 2.0 des articles publiés, dans la langue de l'URL (repli sur le français). */
export async function GET(_request: Request, { params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) return new Response("Not found", { status: 404 });
  const t = await getTranslations({ locale, namespace: "resources" });
  const posts = await listPublishedPosts();
  const feedUrl = `${site.url}/${locale}/ressources/rss.xml`;

  const items = posts
    .flatMap((p) => {
      const title = pickLocalized(p.title, locale);
      if (!title) return [];
      const excerpt = pickLocalized(p.excerpt, locale);
      const link = `${site.url}/${locale}/ressources/${p.slug}`;
      return [
        `<item><title>${xmlEscape(title.text)}</title><link>${xmlEscape(link)}</link><guid isPermaLink="true">${xmlEscape(link)}</guid>` +
          (p.published_at ? `<pubDate>${new Date(p.published_at).toUTCString()}</pubDate>` : "") +
          (excerpt ? `<description>${xmlEscape(excerpt.text)}</description>` : "") +
          `</item>`,
      ];
    })
    .join("");

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>` +
    `<title>${xmlEscape(`AFLEC : ${t("title")}`)}</title>` +
    `<link>${xmlEscape(`${site.url}/${locale}/ressources`)}</link>` +
    `<description>${xmlEscape(t("intro"))}</description>` +
    `<language>${locale}</language>` +
    `<atom:link href="${xmlEscape(feedUrl)}" rel="self" type="application/rss+xml"/>` +
    items +
    `</channel></rss>`;

  return new Response(xml, {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, s-maxage=3600" },
  });
}
