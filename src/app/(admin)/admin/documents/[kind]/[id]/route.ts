import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { DOCUMENT_KINDS, documentResponse, getDocument, type DocumentKind } from "@/lib/commercial/server/documents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Aperçu et téléchargement d'un document par l'administrateur (devis, contrat ou facture). */
export async function GET(_req: Request, ctx: { params: Promise<{ kind: string; id: string }> }) {
  const admin = await getAdminUser();
  if (!admin) return new Response("Unauthorized", { status: 401 });
  const { kind, id } = await ctx.params;
  if (!(DOCUMENT_KINDS as readonly string[]).includes(kind) || !z.uuid().safeParse(id).success) {
    return new Response("Not found", { status: 404 });
  }
  return documentResponse(await getDocument(kind as DocumentKind, id));
}
