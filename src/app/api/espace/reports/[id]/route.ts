import { z } from "zod";
import { getClientSession } from "@/lib/portal/server/session";
import { reportSignedUrl } from "@/lib/subscriptions/server/manage";
import { formatPeriodLabel } from "@/lib/subscriptions/format";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };

/**
 * Téléchargement d'un rapport mensuel. La session du client lit la ligne avec la sécurité par ligne : elle ne
 * rend que SES rapports, et plus aucun pendant une suspension (accès gelé, fichiers conservés). La réponse est
 * une redirection vers une URL signée de 60 secondes ; jamais d'URL publique.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return new Response("Not found", { status: 404, headers: HEADERS });
  const session = await getClientSession();
  if (!session) return new Response("Not found", { status: 404, headers: HEADERS });

  const { data: report } = await session.db
    .from("subscription_reports")
    .select("file_path,period,delivered_at")
    .eq("id", id)
    .maybeSingle();
  if (!report || !report.file_path || !report.delivered_at) return new Response("Not found", { status: 404, headers: HEADERS });

  const ext = report.file_path.includes(".") ? report.file_path.slice(report.file_path.lastIndexOf(".")) : "";
  const name = `rapport-${formatPeriodLabel(report.period, "fr").replace(/\s+/g, "-")}${ext}`;
  const url = await reportSignedUrl(report.file_path, name);
  if (!url) return new Response("Not found", { status: 404, headers: HEADERS });
  return new Response(null, { status: 302, headers: { ...HEADERS, Location: url } });
}
