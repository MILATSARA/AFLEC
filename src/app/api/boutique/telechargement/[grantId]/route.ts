import { resolveDownload } from "@/lib/shop/server/downloads";
import { routing } from "@/i18n/routing";
import { grantPageUrl } from "@/lib/shop/products";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" };

/**
 * Téléchargement par le lien personnel reçu par e-mail : l'identifiant du droit ET son jeton sont exigés. La base
 * refuse un lien expiré, épuisé ou d'une commande non réglée. En cas de succès : redirection vers une URL signée
 * de 60 secondes ; jamais d'URL publique du fichier.
 */
export async function GET(req: Request, ctx: { params: Promise<{ grantId: string }> }) {
  const { grantId } = await ctx.params;
  const url = new URL(req.url);
  const token = url.searchParams.get("t") ?? "";
  const index = Number(url.searchParams.get("f") ?? "0");
  const r = await resolveDownload(grantId, token, index);
  if (r.ok) return new Response(null, { status: 302, headers: { ...HEADERS, Location: r.url } });
  // Lien refusé : retour vers la page du droit (qui explique la raison) quand le couple identifiant/jeton existe.
  if (r.reason === "expired" || r.reason === "exhausted") {
    return new Response(null, { status: 302, headers: { ...HEADERS, Location: grantPageUrl("", routing.defaultLocale, grantId, token) } });
  }
  return new Response("Not found", { status: 404, headers: HEADERS });
}
