import { z } from "zod";
import { getClientSession } from "@/lib/portal/server/session";
import { DOCUMENT_KINDS, documentResponse, getDocument, type DocumentKind } from "@/lib/commercial/server/documents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Documents de l'espace client : la ligne doit être visible par la session (RLS), donc appartenir au client. */
export async function GET(_req: Request, ctx: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await ctx.params;
  if (!(DOCUMENT_KINDS as readonly string[]).includes(kind) || !z.uuid().safeParse(id).success) {
    return new Response("Not found", { status: 404 });
  }
  const session = await getClientSession();
  if (!session) return new Response("Not found", { status: 404 });
  const k = kind as DocumentKind;

  const { db } = session;
  let allowed = false;
  if (k === "devis") {
    const { data } = await db.from("quotes").select("id,status").eq("id", id).maybeSingle();
    allowed = !!data && data.status !== "brouillon";
  } else if (k === "contrat") {
    const { data } = await db.from("contracts").select("id").eq("id", id).maybeSingle();
    allowed = !!data;
  } else {
    const { data } = await db.from("invoices").select("id,status").eq("id", id).maybeSingle();
    allowed = !!data && data.status !== "brouillon";
  }
  if (!allowed) return new Response("Not found", { status: 404 });
  return documentResponse(await getDocument(k, id));
}
