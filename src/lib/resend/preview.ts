import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

let cache: { value: boolean; at: number } | null = null;
const TTL_MS = 15_000;

/**
 * Mode prévisualisation (réglage `emailPreview`) : quand il est actif, aucun e-mail ne part, ni pour les
 * paiements, ni pour les devis, ni pour la newsletter. En cas de doute (base injoignable) on envoie normalement.
 */
export async function isEmailPreview(): Promise<boolean> {
  const now = Date.now();
  if (cache && now - cache.at < TTL_MS) return cache.value;
  let value = false;
  try {
    const { data } = await createAdminClient().from("site_settings").select("value").eq("key", "emailPreview").maybeSingle();
    value = data?.value === true;
  } catch {
    value = false;
  }
  cache = { value, at: now };
  return value;
}

/** Pour les tests et après un changement de réglage. */
export function resetEmailPreviewCache() {
  cache = null;
}
