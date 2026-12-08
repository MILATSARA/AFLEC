import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { localizedEntries } from "@/lib/posts";
import { PostEditor, type PostEditorValues } from "@/components/admin/PostEditor";

const toRecord = (value: unknown): Record<string, string> => Object.fromEntries(localizedEntries(value));

export default async function EditPost({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const { id } = await params;
  const { saved } = await searchParams;

  let post: PostEditorValues = { slug: "", status: "brouillon", tags: "", title: {}, excerpt: {}, body: {} };
  if (id !== "nouveau") {
    if (!z.uuid().safeParse(id).success) notFound();
    const { data } = await admin.supabase.from("posts").select("*").eq("id", id).maybeSingle();
    if (!data) notFound();
    post = {
      id: data.id,
      slug: data.slug,
      status: data.status === "publie" ? "publie" : "brouillon",
      tags: data.tags.join(", "),
      title: toRecord(data.title),
      excerpt: toRecord(data.excerpt),
      body: toRecord(data.body),
    };
  }

  return (
    <div className="max-w-3xl">
      <Link href="/admin/ressources" className="text-sm underline">← Ressources</Link>
      <h1 className="mt-3 text-2xl font-bold">{id === "nouveau" ? "Nouvel article" : "Modifier l'article"}</h1>
      {saved ? <p role="status" className="mt-3 rounded border border-grow bg-white p-3 text-sm">Article enregistré.</p> : null}
      <div className="mt-6">
        <PostEditor post={post} />
      </div>
    </div>
  );
}
