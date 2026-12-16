import { z } from "zod";
import { getClientSession } from "@/lib/portal/server/session";
import { resolveDownload } from "@/lib/shop/server/downloads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };

/**
 * Re-téléchargement depuis « Mes achats » : la session du client lit le droit avec la sécurité par ligne, qui ne
 * rend que SES achats ; un acheteur ne peut donc jamais télécharger le produit d'un autre.
 */
export async function GET(req: Request, ctx: { params: Promise<{ grantId: string }> }) {
  const { grantId } = await ctx.params;
  if (!z.uuid().safeParse(grantId).success) return new Response("Not found", { status: 404, headers: HEADERS });
  const session = await getClientSession();
  if (!session) return new Response("Not found", { status: 404, headers: HEADERS });

  const { data: grant } = await session.db.from("download_grants").select("id").eq("id", grantId).maybeSingle();
  if (!grant) return new Response("Not found", { status: 404, headers: HEADERS });

  const index = Number(new URL(req.url).searchParams.get("f") ?? "0");
  const r = await resolveDownload(grantId, null, index);
  if (r.ok) return new Response(null, { status: 302, headers: { ...HEADERS, Location: r.url } });
  return new Response(r.reason === "expired" || r.reason === "exhausted" ? "Gone" : "Not found", {
    status: r.reason === "expired" || r.reason === "exhausted" ? 410 : 404,
    headers: HEADERS,
  });
}
