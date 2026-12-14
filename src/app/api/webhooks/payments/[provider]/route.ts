import { NextResponse } from "next/server";
import { handleWebhook } from "@/lib/payments/server/webhooks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 64 * 1024;

/**
 * Rappels des fournisseurs de paiement en ligne. Désactivé (404) tant qu'aucun fournisseur n'est activé dans
 * les réglages ET équipé de son secret de signature. Le corps brut est vérifié avant tout traitement.
 */
export async function POST(req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "too_large" }, { status: 413 });
  const result = await handleWebhook(provider, raw, (name) => req.headers.get(name));
  return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
}

export function GET() {
  return new NextResponse("Not found", { status: 404 });
}
