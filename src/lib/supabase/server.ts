import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";
import type { Database } from "./database.types";

export async function createSessionClient() {
  const cookieStore = await cookies();
  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll(list) {
          try {
            list.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            /* appelé depuis un Server Component : ignoré */
          }
        },
      },
    },
  );
}

/** Renvoie l'utilisateur seulement s'il est dans la table admins (RLS). */
export const getAdminUser = cache(async () => {
  // Lire les cookies rend toute page admin dynamique, même si Supabase n'est pas configuré au build.
  await cookies();
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return null;
  try {
    const supabase = await createSessionClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) return null;
    const { data: row } = await supabase.from("admins").select("user_id").eq("user_id", data.user.id).maybeSingle();
    return row ? { user: data.user, supabase } : null;
  } catch {
    return null;
  }
});
