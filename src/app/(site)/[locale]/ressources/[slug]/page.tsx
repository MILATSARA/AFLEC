import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { site } from "@/config/site";
import { formatDate } from "@/lib/format";
import { availableLocales, getPublishedPost, pickLocalized } from "@/lib/posts";
import { asLocale, pageMetadata } from "@/lib/seo";
import { Markdown } from "@/components/Markdown";

export const revalidate = 300;

/** Aucun article connu au build : chaque page est générée à la première visite, puis mise en cache. */
export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ locale: string; slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const post = await getPublishedPost(slug);
  if (!post) return {};
  const lang = asLocale(locale);
  const title = pickLocalized(post.title, lang);
  const excerpt = pickLocalized(post.excerpt, lang);
  // hreflang : seulement les langues où l'article existe vraiment
  const translated = availableLocales(post.body).filter((l) => availableLocales(post.title).includes(l));
  // Sans traduction, la page affiche une autre langue : son URL canonique est celle de cette langue.
  const shown = pickLocalized(post.body, lang)?.lang ?? lang;
  const meta = pageMetadata({
    locale: shown,
    path: `/ressources/${post.slug}`,
    title: title?.text,
    description: excerpt?.text,
    locales: translated.length ? translated : undefined,
    type: "article",
  });
  return {
    ...meta,
    openGraph: { ...meta.openGraph, type: "article", publishedTime: post.published_at ?? undefined },
  };
}

export default async function ArticlePage({ params }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const lang = asLocale(locale);
  const post = await getPublishedPost(slug);
  const title = post ? pickLocalized(post.title, lang) : null;
  const body = post ? pickLocalized(post.body, lang) : null;
  if (!post || !title || !body) notFound();
  const t = await getTranslations("resources");

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: title.text,
    inLanguage: body.lang,
    datePublished: post.published_at ?? undefined,
    author: { "@type": "Organization", name: site.name, url: site.url },
    publisher: { "@type": "Organization", name: site.name, url: site.url },
    mainEntityOfPage: `${site.url}/${lang}/ressources/${post.slug}`,
  };

  return (
    <article>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Link href="/ressources" className="text-sm text-muted underline">
        {t("back")}
      </Link>
      <h1 className="mt-4 max-w-3xl text-4xl font-bold">{title.text}</h1>
      {post.published_at ? (
        <p className="mt-2 text-sm text-muted">{t("publishedOn", { date: formatDate(post.published_at, lang) })}</p>
      ) : null}
      {body.lang !== lang ? (
        <p role="note" className="mt-4 max-w-2xl rounded border border-ochre bg-white p-3 text-sm">
          {t("originalLang", { lang: t(`languages.${body.lang}`) })}
        </p>
      ) : null}
      <div className="mt-6" lang={body.lang}>
        <Markdown>{body.text}</Markdown>
      </div>
    </article>
  );
}
