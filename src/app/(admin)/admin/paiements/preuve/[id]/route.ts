import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { proofSignedUrl } from "@/lib/payments/server/payments";

export const dynamic = "force-dynamic";

/** Capture jointe à un paiement : réservée à l'administrateur, URL signée de 60 secondes. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const admin = await getAdminUser();
  if (!admin || !z.uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });
  const url = await proofSignedUrl(id);
  if (!url) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(null, { status: 302, headers: { Location: url, "Cache-Control": "private, no-store" } });
}
