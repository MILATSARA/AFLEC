import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSessionClient } from "@/lib/supabase/server";

/**
 * Session de l'espace client. Les lectures passent par le client Supabase de la PERSONNE (jeton dans le cookie) :
 * la sécurité par ligne (RLS) ne lui rend que son périmètre, sans que le code ait à filtrer.
 * Le compte est rattaché à la fiche client portant la même adresse, seulement si cette adresse est vérifiée.
 */
export const getClientSession = cache(async () => {
  // Lire les cookies rend la page dynamique, même quand Supabase n'est pas configuré au build.
  await cookies();
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return null;
  try {
    const db = await createSessionClient();
    const { data } = await db.auth.getUser();
    const user = data.user;
    if (!user?.email || !user.email_confirmed_at) return null;
    let { data: client } = await db.from("clients").select("*").limit(1).maybeSingle();
    if (!client) {
      await createAdminClient().rpc("link_client_to_user", { p_user_id: user.id, p_email: user.email });
      ({ data: client } = await db.from("clients").select("*").limit(1).maybeSingle());
    }
    return client ? { user, client, db } : null;
  } catch {
    return null;
  }
});

export type ClientSession = NonNullable<Awaited<ReturnType<typeof getClientSession>>>;
