import { z } from "zod";
import { getClientSession } from "@/lib/portal/server/session";
import { deliverableSignedUrl } from "@/lib/portal/server/projects";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
const VISIBLE = new Set(["livre", "valide", "a_corriger"]);

/**
 * Téléchargement d'un livrable : la session du client lit la ligne avec la sécurité par ligne (donc seulement
 * SES fichiers), le lot doit être livré, et la réponse est une URL signée de 60 secondes. Jamais d'URL publique.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return new Response("Not found", { status: 404, headers: HEADERS });
  const session = await getClientSession();
  if (!session) return new Response("Not found", { status: 404, headers: HEADERS });

  const { data: file } = await session.db
    .from("deliverable_files")
    .select("storage_path,name,lot:deliverable_lots(status)")
    .eq("id", id)
    .maybeSingle();
  if (!file || !file.lot || !VISIBLE.has(file.lot.status)) return new Response("Not found", { status: 404, headers: HEADERS });

  const url = await deliverableSignedUrl(file.storage_path, file.name);
  if (!url) return new Response("Not found", { status: 404, headers: HEADERS });
  return new Response(null, { status: 302, headers: { ...HEADERS, Location: url } });
}
