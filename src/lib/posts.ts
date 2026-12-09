import { routing, isLocale, type Locale } from "@/i18n/routing";
import { createPublicClient } from "@/lib/supabase/public";

export interface PostRow {
  id: string;
  slug: string;
  title: unknown;
  excerpt: unknown;
  body: unknown;
  tags: string[];
  published_at: string | null;
}

/** Textes traduisibles : { fr, en, mg } ; les langues vides sont ignorées. */
export function localizedEntries(value: unknown): [Locale, string][] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const out: [Locale, string][] = [];
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (isLocale(k) && typeof v === "string" && v.trim() !== "") out.push([k, v]);
  }
  return out;
}

export function availableLocales(value: unknown): Locale[] {
  return localizedEntries(value).map(([l]) => l);
}

/**
 * Choisit le texte dans la langue demandée, sinon en français, sinon dans la première langue disponible.
 * `lang` indique la langue réellement utilisée (pour afficher le bandeau de repli).
 */
export function pickLocalized(value: unknown, locale: Locale): { text: string; lang: Locale } | null {
  const entries = new Map(localizedEntries(value));
  const wanted = entries.get(locale);
  if (wanted) return { text: wanted, lang: locale };
  const fallback = entries.get(routing.defaultLocale);
  if (fallback) return { text: fallback, lang: routing.defaultLocale };
  const first = [...entries.entries()][0];
  return first ? { text: first[1], lang: first[0] } : null;
}

const columns = "id,slug,title,excerpt,body,tags,published_at";

/** Articles publiés (la RLS ne laisse passer que status = 'publie'). */
export async function listPublishedPosts(): Promise<PostRow[]> {
  try {
    const db = createPublicClient();
    if (!db) return [];
    const { data, error } = await db
      .from("posts")
      .select(columns)
      .eq("status", "publie")
      .order("published_at", { ascending: false })
      .limit(200);
    return error || !data ? [] : (data as PostRow[]);
  } catch {
    return [];
  }
}

export async function getPublishedPost(slug: string): Promise<PostRow | null> {
  try {
    const db = createPublicClient();
    if (!db) return null;
    const { data } = await db.from("posts").select(columns).eq("status", "publie").eq("slug", slug).maybeSingle();
    return (data as PostRow | null) ?? null;
  } catch {
    return null;
  }
}

/** Échappement XML pour le flux RSS. */
export function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
