# AFLEC : conventions du projet

- Boutique de services : catalogue de forfaits, prix visibles (`showPrices` vrai), délai de 5 jours maximum par lot (`DELIVERY_MAX_DAYS` dans `src/config/site.ts`).
- Toute chaîne visible passe par `messages/{fr,en,mg}.json (mg = ébauche à relire, voir `pnpm i18n:review`)`. Jamais de contact ni de donnée personnelle en dur.
- Aucun contenu inventé : marqueurs `[À COMPLÉTER]`. Les réalisations sont des démonstrations.
- Secrets : seulement `.env.local` (ignoré par git) et les tableaux de bord. `SUPABASE_SERVICE_ROLE_KEY` côté serveur uniquement.
- RLS sur chaque table. Commits Conventional Commits. Avant fusion : `pnpm lint && pnpm typecheck && pnpm test && pnpm build`.
- Le fichier `src/proxy.ts` remplace l'ancien middleware (Next 16).
