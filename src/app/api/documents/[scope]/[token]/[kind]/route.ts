import { createAdminClient } from "@/lib/supabase/admin";
import { DOCUMENT_KINDS, documentResponse, getDocument, type DocumentKind } from "@/lib/commercial/server/documents";
import { findOrderByToken, findQuoteByToken } from "@/lib/commercial/server/data";
import { findSubscriptionByToken } from "@/lib/subscriptions/server/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Téléchargement d'un document par le client, avec le jeton secret de son lien (devis ou commande).
 * Le jeton n'ouvre que les documents de SON dossier ; la réponse est une URL signée de 60 secondes.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ scope: string; token: string; kind: string }> }) {
  const { scope, token, kind } = await ctx.params;
  if (scope === "abonnement") {
    // Abonnement : le dernier segment est l'identifiant d'une facture du dossier ouvert par le jeton.
    const b = await findSubscriptionByToken(token);
    const invoice = b?.invoices.find((i) => i.id === kind && i.status !== "brouillon");
    if (!invoice) return new Response("Not found", { status: 404 });
    return documentResponse(await getDocument("facture", invoice.id));
  }
  if (!(DOCUMENT_KINDS as readonly string[]).includes(kind)) return new Response("Not found", { status: 404 });
  const k = kind as DocumentKind;

  let contractId: string | null = null;
  let quoteId: string | null = null;
  let orderId: string | null = null;
  if (scope === "devis") {
    const b = await findQuoteByToken(token);
    if (!b) return new Response("Not found", { status: 404 });
    quoteId = b.quote.id;
    contractId = b.contract?.id ?? null;
  } else if (scope === "commande") {
    const b = await findOrderByToken(token);
    if (!b) return new Response("Not found", { status: 404 });
    contractId = b.contract?.id ?? null;
    orderId = b.order.id;
  } else {
    return new Response("Not found", { status: 404 });
  }

  if (k === "devis") {
    if (!quoteId) return new Response("Not found", { status: 404 });
    return documentResponse(await getDocument("devis", quoteId));
  }
  if (k === "contrat") {
    if (!contractId) return new Response("Not found", { status: 404 });
    return documentResponse(await getDocument("contrat", contractId));
  }

  // Facture de la commande : l'acompte d'un contrat (qui porte aussi les produits numériques d'un panier mixte),
  // ou la facture « boutique » d'une commande de produits seuls.
  const invoices = createAdminClient().from("invoices").select("id").in("kind", ["acompte", "boutique"]).order("created_at").limit(1);
  const { data: inv } = contractId
    ? await invoices.eq("contract_id", contractId).maybeSingle()
    : orderId
      ? await invoices.eq("order_id", orderId).maybeSingle()
      : { data: null };
  if (!inv) return new Response("Not found", { status: 404 });
  return documentResponse(await getDocument("facture", inv.id));
}
