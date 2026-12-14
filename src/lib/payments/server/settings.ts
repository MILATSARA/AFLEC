import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { defaultPaymentSettings, parsePaymentSettings, type PaymentSettings } from "../config";

/**
 * Réglages de paiement : lus par le serveur seulement (service_role). Les coordonnées de paiement ne sont jamais
 * lisibles par l'API publique, elles ne sont montrées qu'aux clients qui ont une facture à régler.
 */
export async function getPaymentSettings(): Promise<PaymentSettings> {
  try {
    const { data, error } = await createAdminClient()
      .from("site_settings")
      .select("key,value")
      .in("key", ["payment_providers", "mobileMoneyAccounts", "bankDetails", "emailPreview"]);
    if (error || !data) return defaultPaymentSettings;
    return parsePaymentSettings(data);
  } catch {
    return defaultPaymentSettings;
  }
}
