import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { offers } from "@/config/site";
import { getAdminUser } from "@/lib/supabase/server";
import { loadCatalog } from "@/lib/commercial/server/catalog";
import { defaultValidUntil } from "@/lib/commercial/quote";
import { QuoteForm, type LineDefault } from "@/components/admin/QuoteForm";
import { isLocale } from "@/i18n/routing";

export const dynamic = "force-dynamic";

export default async function NewQuotePage({ searchParams }: { searchParams: Promise<{ lead?: string }> }) {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const { lead: leadId } = await searchParams;
  const catalog = await loadCatalog();

  // Depuis une demande : le client et le besoin sont préremplis.
  const lead = leadId && z.uuid().safeParse(leadId).success
    ? (await admin.supabase.from("leads").select("*").eq("id", leadId).maybeSingle()).data
    : null;
  const lines: LineDefault[] = [];
  if (lead) {
    const offer = offers.find((o) => o.leadService === lead.service);
    const s = offer ? catalog.find((c) => c.code === offer.slug) : undefined;
    if (s) {
      lines.push({
        serviceCode: s.code,
        labelFr: s.name.fr ?? s.code,
        labelEn: s.name.en ?? "",
        labelMg: s.name.mg ?? "",
        qty: 1,
        unitPrice: s.priceMga ?? 0,
        lotNo: 1,
        deliveryDays: Math.min(5, s.deliveryDays),
      });
    }
  }

  return (
    <div className="max-w-4xl">
      <Link href="/admin/devis" className="text-sm underline">← Devis</Link>
      <h1 className="mt-3 text-2xl font-bold">Nouveau devis</h1>
      {lead ? <p className="mt-2 text-sm text-muted">Préparé à partir de la demande de {lead.full_name}.</p> : null}
      <div className="mt-6">
        <QuoteForm
          catalog={catalog}
          defaults={{
            leadId: lead?.id,
            clientName: lead?.full_name ?? "",
            clientEmail: lead?.email ?? "",
            clientOrganisation: lead?.organisation ?? "",
            clientPhone: lead?.phone ?? "",
            clientCountry: "",
            currency: "MGA",
            locale: isLocale(lead?.locale) ? lead!.locale : "fr",
            validUntil: defaultValidUntil(),
            notes: "",
            lines,
          }}
        />
      </div>
    </div>
  );
}
