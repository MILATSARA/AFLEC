# AFLEC

Boutique en ligne de services du cabinet AFLEC (études économétriques et de données), Antsiranana, Madagascar.

- Next.js (App Router), TypeScript strict, Tailwind, next-intl (fr, en, mg), Supabase, Resend, Vercel.
- Démarrage : `pnpm install`, copier `.env.example` vers `.env.local`, `pnpm dev`.
- Contrôles : `pnpm lint && pnpm typecheck && pnpm test && pnpm i18n:check && pnpm build`.
- Traductions : `messages/{fr,en,mg}.json` (même arborescence). `pnpm i18n:check` échoue si une clé manque, si une valeur est vide ou si les `{variables}` diffèrent. Le malagasy est une ébauche : `pnpm i18n:review` liste les clés à faire relire (`messages/_review.json`, `--sync` ajoute les nouvelles clés).
- Tests de bout en bout (Playwright) : `E2E_BASE_URL=https://… pnpm test:e2e` ; `E2E_CHANNEL=msedge` utilise Edge déjà installé. Le test du formulaire de contact lit `NEXT_PUBLIC_SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` dans le shell (jamais dans le dépôt) et supprime sa ligne de test.
- État du projet et variables requises : `docs/STATUS.md`.
