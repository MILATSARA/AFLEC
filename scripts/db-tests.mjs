// Lance les tests SQL d'intégration (scripts/db-tests/*.sql) contre la base distante du projet.
// Chaque fichier annule sa transaction : le résultat est lu dans le message d'erreur final.
//   node scripts/db-tests.mjs            (nécessite `supabase login` et le projet lié)
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const REF = process.env.SUPABASE_PROJECT_REF ?? "zivdjhnrngvbnubowvfj";
const dir = new URL("./db-tests/", import.meta.url);
let failed = 0;

for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  const path = join(dir.pathname.replace(/^\/([A-Za-z]:)/, "$1"), file);
  const r = spawnSync("npx", ["supabase", "db", "query", `--remote=${REF}`, "--yes", "-f", path], {
    encoding: "utf8",
    shell: true,
  });
  const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
  const ok = out.match(/TESTS_OK: (\d+) assertions/);
  if (ok) {
    console.log(`OK   ${file} : ${ok[1]} assertions`);
  } else {
    failed += 1;
    const fail = out.match(/FAIL[^\n"]*/);
    console.log(`FAIL ${file} : ${fail ? fail[0] : out.slice(-600)}`);
  }
}
process.exit(failed ? 1 : 0);
