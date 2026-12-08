"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";

export interface PostFormState {
  error?: string;
}

const LANGS = ["fr", "en", "mg"] as const;
const slugRe = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const schema = z.object({
  id: z.uuid().optional(),
  slug: z.string().trim().min(2).max(80).regex(slugRe),
  status: z.enum(["brouillon", "publie"]),
  tags: z.string().max(400),
});

/** Ne garde que les langues renseignées. */
function collect(formData: FormData, prefix: string, max: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of LANGS) {
    const v = String(formData.get(`${prefix}_${l}`) ?? "").trim();
    if (v) out[l] = v.slice(0, max);
  }
  return out;
}

export async function savePost(_prev: PostFormState, formData: FormData): Promise<PostFormState> {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");

  const parsed = schema.safeParse({
    id: String(formData.get("id") ?? "") || undefined,
    slug: formData.get("slug"),
    status: formData.get("status"),
    tags: String(formData.get("tags") ?? ""),
  });
  if (!parsed.success) {
    return { error: "Identifiant d'URL invalide : lettres minuscules, chiffres et tirets seulement (ex. mon-article)." };
  }
  const title = collect(formData, "title", 200);
  const excerpt = collect(formData, "excerpt", 500);
  const body = collect(formData, "body", 60_000);

  // Chaque langue qui a un texte doit aussi avoir un titre (et inversement).
  for (const l of LANGS) {
    if (Boolean(body[l]) !== Boolean(title[l])) {
      return { error: `Langue ${l.toUpperCase()} : renseignez à la fois le titre et le texte, ou aucun des deux.` };
    }
  }
  if (parsed.data.status === "publie" && !(title.fr && body.fr)) {
    return { error: "Pour publier, le titre et le texte en français sont obligatoires (langue de repli)." };
  }

  const tags = [...new Set(parsed.data.tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))]
    .slice(0, 10)
    .map((t) => t.slice(0, 30));

  let publishedAt: string | null = null;
  if (parsed.data.id) {
    const { data: current } = await admin.supabase.from("posts").select("published_at").eq("id", parsed.data.id).maybeSingle();
    publishedAt = current?.published_at ?? null;
  }
  if (parsed.data.status === "publie" && !publishedAt) publishedAt = new Date().toISOString();

  const row = {
    slug: parsed.data.slug,
    status: parsed.data.status,
    title,
    excerpt,
    body,
    tags,
    published_at: publishedAt,
  };

  const result = parsed.data.id
    ? await admin.supabase.from("posts").update(row).eq("id", parsed.data.id).select("id").single()
    : await admin.supabase.from("posts").insert(row).select("id").single();
  if (result.error || !result.data) {
    return {
      error: result.error?.code === "23505" ? "Cet identifiant d'URL est déjà utilisé par un autre article." : "Enregistrement impossible. Réessayez.",
    };
  }

  // Les pages publiques sont mises en cache : on les régénère pour que la publication soit immédiate.
  revalidatePath("/", "layout");
  redirect(`/admin/ressources/${result.data.id}?saved=1`);
}
