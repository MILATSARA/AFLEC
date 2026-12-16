import "server-only";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashToken, looksLikeToken, makeToken } from "@/lib/newsletter";

const COOKIE = "aflec_cart";
const COOKIE_MAX_AGE = 30 * 24 * 3600;
export const MAX_CARTS_PER_HOUR = 20;

/** Identifiant du panier de la session en cours (cookie httpOnly ; seule l'empreinte du jeton est stockée). */
export async function sessionCartId(): Promise<string | null> {
  const jar = await cookies();
  const v = jar.get(COOKIE)?.value;
  if (!v || !looksLikeToken(v)) return null;
  const db = createAdminClient();
  const { data } = await db.from("carts").select("id").eq("session_hash", hashToken(v)).maybeSingle();
  return data?.id ?? null;
}

/** Panier de la session, créé au besoin (20 créations par heure et par adresse au plus). */
export async function ensureCart(ipHash: string): Promise<{ id: string } | "rate"> {
  const existing = await sessionCartId();
  if (existing) return { id: existing };
  const db = createAdminClient();
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await db
    .from("carts")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .gte("created_at", since);
  if ((count ?? 0) >= MAX_CARTS_PER_HOUR) return "rate";
  const { token, hash } = makeToken();
  const { data, error } = await db.from("carts").insert({ session_hash: hash, ip_hash: ipHash }).select("id").single();
  if (error || !data) throw new Error("panier non créé");
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: COOKIE_MAX_AGE,
  });
  return { id: data.id };
}
