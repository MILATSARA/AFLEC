import { NextResponse } from "next/server";
import { unsubscribeSigned } from "@/lib/newsletter-db";

/**
 * Désinscription « un clic » (RFC 8058) : les clients de messagerie envoient un POST vers
 * l'URL de l'en-tête List-Unsubscribe. Un GET (aperçu, robot) ne désinscrit personne.
 */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const ok = await unsubscribeSigned(url.searchParams.get("id") ?? "", url.searchParams.get("sig") ?? "");
  return NextResponse.json({ ok }, { status: ok ? 200 : 400 });
}

export function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
