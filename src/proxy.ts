import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

export default createMiddleware(routing);

export const config = {
  // Exclut l'admin, l'API, les fichiers statiques et internes.
  matcher: ["/((?!admin|api|_next|_vercel|.*\\..*).*)"],
};
