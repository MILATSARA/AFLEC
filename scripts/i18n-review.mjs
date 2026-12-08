// Liste les clés malagasy qui n'ont pas encore été relues par un locuteur natif.
//   pnpm i18n:review          affiche les clés non relues
//   pnpm i18n:review --sync   ajoute à _review.json les nouvelles clés mg et retire les clés supprimées
// Pour valider une clé après relecture : la déplacer de « unreviewed » vers « reviewed ».
import { existsSync, writeFileSync } from "node:fs";
import { loadFlat, readJson, reviewFile } from "./i18n-lib.mjs";

const mg = loadFlat("mg");
const keys = Object.keys(mg);
const current = existsSync(reviewFile) ? (readJson(reviewFile).mg ?? {}) : {};
let reviewed = (current.reviewed ?? []).filter((k) => k in mg);
let unreviewed = (current.unreviewed ?? []).filter((k) => k in mg && !reviewed.includes(k));

if (process.argv.includes("--sync")) {
  const known = new Set([...reviewed, ...unreviewed]);
  for (const k of keys) if (!known.has(k)) unreviewed.push(k);
  unreviewed = keys.filter((k) => unreviewed.includes(k));
  reviewed = keys.filter((k) => reviewed.includes(k));
  const file = {
    _comment:
      "Suivi de relecture des traductions malagasy (ébauches). Déplacez une clé de « unreviewed » vers « reviewed » après relecture par un locuteur natif.",
    mg: { reviewed, unreviewed },
  };
  writeFileSync(reviewFile, JSON.stringify(file, null, 2) + "\n", "utf8");
  console.log(`_review.json mis à jour : ${unreviewed.length} non relue(s), ${reviewed.length} relue(s).`);
} else {
  const known = new Set([...reviewed, ...unreviewed]);
  const untracked = keys.filter((k) => !known.has(k));
  const todo = [...unreviewed, ...untracked];
  console.log(`Clés malagasy à relire : ${todo.length} sur ${keys.length}.`);
  for (const k of todo) console.log(`  ${k}: ${mg[k]}`);
}
