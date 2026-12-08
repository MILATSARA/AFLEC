import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { formatDate } from "@/lib/format";
import { listPublishedPosts, pickLocalized } from "@/lib/posts";
import { asLocale, pageMetadata } from "@/lib/seo";

/** Nouvelle liste toutes les 5 minutes : les articles viennent de la base. */
export const revalidate = 300;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "resources" });
  const meta = pageMetadata({ locale: asLocale(locale), path: "/ressources", title: t("title"), description: t("intro") });
  return {
    ...meta,
    alternates: {
      ...meta.alternates,
      types: { "application/rss+xml": `/${asLocale(locale)}/ressources/rss.xml` },
    },
  };
}

export default async function ResourcesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const lang = asLocale(locale);
  const [t, posts] = await Promise.all([getTranslations("resources"), listPublishedPosts()]);

  const items = posts.flatMap((p) => {
    const title = pickLocalized(p.title, lang);
    if (!title) return [];
    return [{ post: p, title, excerpt: pickLocalized(p.excerpt, lang) }];
  });

  return (
    <div className="max-w-3xl">
      <h1 className="text-4xl font-bold">{t("title")}</h1>
      <p className="mt-3 text-muted">{t("intro")}</p>
      <p className="mt-2 text-sm">
        {/* Flux RSS : fichier XML, pas une page de l'application */}
        <a href={`/${lang}/ressources/rss.xml`} className="underline">{t("rss")}</a>
      </p>

      {items.length === 0 ? (
        <p className="mt-10 rounded-lg border border-line bg-white p-6 text-muted">{t("empty")}</p>
      ) : (
        <ul className="mt-8 space-y-4">
          {items.map(({ post, title, excerpt }) => (
            <li key={post.id} className="rounded-lg border border-line bg-white p-5">
              <h2 className="text-xl font-bold">
                <Link href={`/ressources/${post.slug}`} className="underline-offset-2 hover:underline">
                  {title.text}
                </Link>
              </h2>
              {post.published_at ? (
                <p className="mt-1 text-xs text-muted">{t("publishedOn", { date: formatDate(post.published_at, lang) })}</p>
              ) : null}
              {title.lang !== lang ? (
                <p className="mt-1 text-xs text-muted">{t("originalLang", { lang: t(`languages.${title.lang}`) })}</p>
              ) : null}
              {excerpt ? <p className="mt-2 text-muted">{excerpt.text}</p> : null}
              <Link href={`/ressources/${post.slug}`} className="mt-3 inline-block text-sm font-semibold underline">
                {t("readMore")}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
