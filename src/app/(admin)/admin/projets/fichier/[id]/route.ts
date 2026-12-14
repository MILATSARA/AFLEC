import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { deliverableSignedUrl } from "@/lib/portal/server/projects";

export const dynamic = "force-dynamic";

/** Livrable déposé : téléchargeable par l'administrateur, URL signée de 60 secondes. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const admin = await getAdminUser();
  if (!admin || !z.uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });
  const { data: f } = await admin.supabase.from("deliverable_files").select("storage_path,name").eq("id", id).maybeSingle();
  if (!f) return new NextResponse("Not found", { status: 404 });
  const url = await deliverableSignedUrl(f.storage_path, f.name);
  if (!url) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(null, { status: 302, headers: { Location: url, "Cache-Control": "private, no-store" } });
}
