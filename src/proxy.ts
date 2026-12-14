import createMiddleware from "next-intl/middleware";
import { createServerClient } from "@supabase/ssr";
import type { NextRequest } from "next/server";
import { routing } from "./i18n/routing";

const intl = createMiddleware(routing);
const PORTAL = /^\/(fr|en|mg)\/espace(\/|$)/;

/**
 * Internationalisation partout ; dans l'espace client, en plus, la session Supabase est renouvelée ici :
 * un jeton expiré (1 h) est rafraîchi et le nouveau cookie est posé sur la réponse, car une page serveur
 * ne peut pas écrire de cookie. Sans cela, le client serait déconnecté au bout d'une heure.
 */
export default async function proxy(request: NextRequest) {
  const response = intl(request);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (url && anon && PORTAL.test(request.nextUrl.pathname) && request.cookies.getAll().some((c) => c.name.startsWith("sb-"))) {
    try {
      const supabase = createServerClient(url, anon, {
        cookies: {
          getAll: () => request.cookies.getAll(),
          setAll: (list) => list.forEach(({ name, value, options }) => response.cookies.set(name, value, options)),
        },
      });
      await supabase.auth.getUser();
    } catch {
      /* le renouvellement est un confort : en cas d'échec la page décidera de la connexion */
    }
  }
  return response;
}

export const config = {
  // Exclut l'admin, l'API, les fichiers statiques et internes.
  matcher: ["/((?!admin|api|_next|_vercel|.*\\..*).*)"],
};
