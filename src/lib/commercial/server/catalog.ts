import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { CatalogEntry } from "@/components/admin/QuoteForm";

/** Catalogue actif pour le sélecteur de forfaits de l'administration. */
export async function loadCatalog(): Promise<CatalogEntry[]> {
  const { data } = await createAdminClient()
    .from("services")
    .select("code,name,price_mga,delivery_days")
    .eq("active", true)
    .order("price_mga", { ascending: true });
  return (data ?? []).map((s) => ({
    code: s.code,
    name: (s.name ?? {}) as CatalogEntry["name"],
    priceMga: s.price_mga,
    deliveryDays: s.delivery_days,
  }));
}
