import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/supabase/server";
import { toCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";

const major = (cents: number) => (cents / 100).toFixed(2);

/** Exports comptables (CSV) des factures et des paiements : administrateur seulement. */
export async function GET(_req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const { kind } = await ctx.params;
  const admin = await getAdminUser();
  if (!admin) return new NextResponse("Not found", { status: 404 });

  let rows: Record<string, unknown>[];
  if (kind === "factures") {
    const { data } = await admin.supabase
      .from("invoices")
      .select("number,kind,status,currency,total_cents,issued_at,due_date,paid_at, client:clients(name,email)")
      .order("issued_at", { ascending: false });
    rows = (data ?? []).map((i) => ({
      numero: i.number,
      type: i.kind,
      statut: i.status,
      client: i.client?.name ?? "",
      email: i.client?.email ?? "",
      devise: i.currency,
      montant: major(i.total_cents),
      emise_le: i.issued_at,
      echeance: i.due_date ?? "",
      payee_le: i.paid_at ?? "",
    }));
  } else if (kind === "paiements") {
    const { data } = await admin.supabase
      .from("payments")
      .select("provider,provider_ref,operator,status,currency,amount_cents,created_at,confirmed_at,confirmed_by, invoice:invoices(number, client:clients(name,email))")
      .order("created_at", { ascending: false });
    rows = (data ?? []).map((p) => ({
      declare_le: p.created_at,
      facture: p.invoice?.number ?? "",
      client: p.invoice?.client?.name ?? "",
      email: p.invoice?.client?.email ?? "",
      moyen: p.provider,
      operateur: p.operator ?? "",
      reference: p.provider_ref,
      statut: p.status,
      devise: p.currency,
      montant: major(p.amount_cents),
      confirme_le: p.confirmed_at ?? "",
      confirme_par: p.confirmed_by ?? "",
    }));
  } else if (kind === "inscriptions") {
    // Inscriptions aux ressources gratuites, avec la date du consentement et celle de la confirmation par e-mail.
    const { data } = await admin.supabase
      .from("lead_magnet_signups")
      .select("email,locale,consent,consent_at,confirmed_at,created_at, product:products(slug,title)")
      .order("created_at", { ascending: false });
    rows = (data ?? []).map((s) => ({
      email: s.email,
      produit: s.product?.slug ?? "",
      langue: s.locale,
      consentement: s.consent ? "oui" : "non",
      consentement_le: s.consent_at,
      confirme_le: s.confirmed_at ?? "",
      inscrit_le: s.created_at,
    }));
  } else {
    return new NextResponse("Not found", { status: 404 });
  }
  return new NextResponse(toCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${kind}-aflec.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
