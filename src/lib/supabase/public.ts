import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

/** Client anonyme (lecture publique soumise à la RLS). Renvoie null si Supabase n'est pas configuré. */
export function createPublicClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
