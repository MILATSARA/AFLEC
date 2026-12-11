import "server-only";
import { createElement } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  ContractDocument,
  InvoiceDocument,
  QuoteDocument,
  renderPdf,
} from "@/lib/pdf/documents";
import { contractPdfData, invoicePdfData, quotePdfData } from "./data";

export type DocumentKind = "devis" | "contrat" | "facture";
export const DOCUMENT_KINDS: readonly DocumentKind[] = ["devis", "contrat", "facture"];

const BUCKET = "documents";
const SIGNED_URL_SECONDS = 60;

interface Rendered {
  buffer: Buffer;
  /** Les PDF définitifs sont conservés dans le bucket privé ; un brouillon n'est jamais stocké. */
  storable: boolean;
  /** Versionne le chemin : un changement de statut produit un nouveau fichier. */
  version: string;
  clientId: string | null;
  filename: string;
}

async function render(kind: DocumentKind, id: string): Promise<Rendered | null> {
  const db = createAdminClient();
  if (kind === "devis") {
    const d = await quotePdfData(id);
    if (!d) return null;
    const { data: q } = await db.from("quotes").select("client_id,status").eq("id", id).maybeSingle();
    return {
      buffer: await renderPdf(createElement(QuoteDocument, { d })),
      storable: !d.draft,
      version: q?.status ?? "final",
      clientId: q?.client_id ?? null,
      filename: `${d.number}.pdf`,
    };
  }
  if (kind === "contrat") {
    const d = await contractPdfData(id);
    if (!d) return null;
    const { data: c } = await db.from("contracts").select("client_id,status").eq("id", id).maybeSingle();
    return {
      buffer: await renderPdf(createElement(ContractDocument, { d })),
      storable: c?.status === "signe" || c?.status === "envoye",
      version: c?.status ?? "envoye",
      clientId: c?.client_id ?? null,
      filename: `contrat-${d.body.reference}.pdf`,
    };
  }
  const d = await invoicePdfData(id);
  if (!d) return null;
  const { data: inv } = await db.from("invoices").select("client_id,status").eq("id", id).maybeSingle();
  return {
    buffer: await renderPdf(createElement(InvoiceDocument, { d })),
    storable: inv?.status !== "brouillon",
    version: inv?.status ?? "emise",
    clientId: inv?.client_id ?? null,
    filename: `${d.number}.pdf`,
  };
}

export type DocumentResult = { url: string } | { buffer: Buffer; filename: string } | null;

/**
 * Renvoie une URL signée de 60 secondes vers le PDF stocké (généré et conservé au besoin),
 * ou le PDF lui-même pour un brouillon qui n'est jamais stocké.
 */
export async function getDocument(kind: DocumentKind, id: string): Promise<DocumentResult> {
  const db = createAdminClient();
  const { data: row } = await db.from("documents").select("path").eq("kind", kind).eq("entity_id", id).maybeSingle();

  // Version attendue : on la déduit du statut courant, sans rendre le PDF si le fichier est déjà là.
  const status = await currentStatus(kind, id);
  if (status === null) return null;
  const wanted = `${kind}/${id}-${status}.pdf`;
  if (row?.path === wanted && status !== "brouillon") {
    const { data } = await db.storage.from(BUCKET).createSignedUrl(wanted, SIGNED_URL_SECONDS);
    if (data?.signedUrl) return { url: data.signedUrl };
  }

  const r = await render(kind, id);
  if (!r) return null;
  if (!r.storable) return { buffer: r.buffer, filename: r.filename };

  const path = `${kind}/${id}-${r.version}.pdf`;
  const up = await db.storage.from(BUCKET).upload(path, r.buffer, { contentType: "application/pdf", upsert: true });
  if (up.error) return { buffer: r.buffer, filename: r.filename };
  await db.from("documents").upsert({ kind, entity_id: id, client_id: r.clientId, path }, { onConflict: "kind,entity_id" });
  if (row?.path && row.path !== path) await db.storage.from(BUCKET).remove([row.path]);
  const { data } = await db.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
  return data?.signedUrl ? { url: data.signedUrl } : { buffer: r.buffer, filename: r.filename };
}

async function currentStatus(kind: DocumentKind, id: string): Promise<string | null> {
  const db = createAdminClient();
  const table = kind === "devis" ? "quotes" : kind === "contrat" ? "contracts" : "invoices";
  const { data } = await db.from(table).select("status").eq("id", id).maybeSingle();
  return data?.status ?? null;
}

/** Réponse HTTP d'un téléchargement : redirection vers l'URL signée, ou PDF direct pour un brouillon. */
export function documentResponse(result: DocumentResult): Response {
  if (!result) return new Response("Not found", { status: 404 });
  const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
  if ("url" in result) return new Response(null, { status: 302, headers: { ...headers, Location: result.url } });
  return new Response(new Uint8Array(result.buffer), {
    headers: {
      ...headers,
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${result.filename.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
    },
  });
}
