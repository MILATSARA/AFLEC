import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminUser } from "@/lib/supabase/server";
import { pickLocalized } from "@/lib/posts";
import { availableLocales } from "@/lib/posts";

export default async function AdminPosts() {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const { data: posts } = await admin.supabase
    .from("posts")
    .select("id,slug,status,title,body,published_at,created_at")
    .order("created_at", { ascending: false })
    .limit(200);

  return (
    <div>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Ressources</h1>
        <Link href="/admin/ressources/nouveau" className="rounded bg-ink px-4 py-2 text-sm font-semibold text-paper">
          Nouvel article
        </Link>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line">
              <th className="py-2">Titre</th><th>Statut</th><th>Langues</th><th>Publié le</th>
            </tr>
          </thead>
          <tbody>
            {(posts ?? []).map((p) => (
              <tr key={p.id} className="border-b border-line">
                <td className="py-2">
                  <Link className="underline" href={`/admin/ressources/${p.id}`}>
                    {pickLocalized(p.title, "fr")?.text ?? p.slug}
                  </Link>
                </td>
                <td>{p.status}</td>
                <td>{availableLocales(p.body).join(", ") || "-"}</td>
                <td>{p.published_at ? new Date(p.published_at).toLocaleDateString("fr-FR") : "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {posts && posts.length === 0 ? <p className="mt-4 text-muted">Aucun article.</p> : null}
      </div>
    </div>
  );
}
