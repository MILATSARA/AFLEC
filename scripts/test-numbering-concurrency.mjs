// Test de concurrence de la numérotation : N appels simultanés doivent produire N numéros
// distincts et consécutifs, sans trou. Réservé à une base SANS document émis : le script
// remet les compteurs à zéro à la fin et refuse de tourner si un devis, une facture ou une
// commande existe déjà.
//   NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/test-numbering-concurrency.mjs
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis.");
  process.exit(2);
}
const db = createClient(url, key, { auth: { persistSession: false } });
const N = Number(process.env.N ?? 40);

for (const table of ["quotes", "invoices", "orders"]) {
  const { count, error } = await db.from(table).select("id", { count: "exact", head: true });
  if (error) throw error;
  if (count) {
    console.error(`Refus : la table ${table} contient déjà ${count} ligne(s). Ce test réinitialise les compteurs.`);
    process.exit(2);
  }
}

await db.from("doc_counters").delete().eq("kind", "quote");
const results = await Promise.all(
  Array.from({ length: N }, () => db.rpc("next_doc_number", { p_kind: "quote" })),
);
const errors = results.filter((r) => r.error);
if (errors.length) {
  console.error("Erreurs RPC :", errors.map((e) => e.error.message));
  process.exit(1);
}
const numbers = results.map((r) => r.data);
const ranks = numbers.map((n) => Number(n.slice(-4))).sort((a, b) => a - b);
const distinct = new Set(numbers).size === N;
const gapless = ranks.every((n, i) => n === i + 1);
await db.from("doc_counters").delete().eq("kind", "quote");

console.log(JSON.stringify({ appels: N, distincts: distinct, sansTrou: gapless, premier: numbers.sort()[0], dernier: numbers.sort().at(-1) }));
process.exit(distinct && gapless ? 0 : 1);
