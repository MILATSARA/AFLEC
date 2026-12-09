// Vérifie que chaque langue a exactement les mêmes clés que le français,
// sans valeur vide ni écart de {variables}, et que _review.json suit toutes les clés mg.
import { existsSync } from "node:fs";
import { loadFlat, locales, placeholders, readJson, reference, reviewFile } from "./i18n-lib.mjs";

const errors = [];
const ref = loadFlat(reference);
const langs = locales();

for (const lang of langs) {
  if (lang === reference) continue;
  const cur = loadFlat(lang);
  for (const key of Object.keys(ref)) {
    if (!(key in cur)) errors.push(`[${lang}] clé manquante : ${key}`);
  }
  for (const key of Object.keys(cur)) {
    if (!(key in ref)) errors.push(`[${lang}] clé en trop (absente de ${reference}) : ${key}`);
  }
  for (const [key, value] of Object.entries(cur)) {
    if (typeof value !== "string" || value.trim() === "") {
      errors.push(`[${lang}] valeur vide ou non textuelle : ${key}`);
      continue;
    }
    if (key in ref && typeof ref[key] === "string") {
      const a = placeholders(ref[key]).join(",");
      const b = placeholders(value).join(",");
      if (a !== b) errors.push(`[${lang}] variables différentes pour ${key} : {${a}} attendu, {${b}} trouvé`);
    }
  }
}

for (const [key, value] of Object.entries(ref)) {
  if (typeof value !== "string" || value.trim() === "") errors.push(`[${reference}] valeur vide ou non textuelle : ${key}`);
}

// Suivi de relecture : chaque clé mg doit être dans « unreviewed » ou « reviewed ».
if (langs.includes("mg")) {
  if (!existsSync(reviewFile)) {
    errors.push("messages/_review.json est absent (lancez : pnpm i18n:review --sync)");
  } else {
    const review = readJson(reviewFile).mg ?? {};
    const tracked = new Set([...(review.unreviewed ?? []), ...(review.reviewed ?? [])]);
    const mg = loadFlat("mg");
    const untracked = Object.keys(mg).filter((k) => !tracked.has(k));
    if (untracked.length) {
      errors.push(`_review.json ne suit pas ${untracked.length} clé(s) mg (lancez : pnpm i18n:review --sync), ex. ${untracked[0]}`);
    }
    const stale = [...tracked].filter((k) => !(k in mg));
    if (stale.length) errors.push(`_review.json contient ${stale.length} clé(s) inexistante(s), ex. ${stale[0]}`);
  }
}

if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`\ni18n:check ÉCHEC : ${errors.length} problème(s).`);
  process.exit(1);
}
console.log(`i18n:check OK : ${langs.join(", ")} (${Object.keys(ref).length} clés par langue).`);
