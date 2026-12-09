import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// I18N_MESSAGES_DIR permet aux tests de viser un dossier de fixtures.
export const messagesDir = process.env.I18N_MESSAGES_DIR || join(root, "messages");
export const reference = "fr";

export function readJson(file) {
  // Retire un éventuel BOM pour tolérer les éditeurs Windows.
  return JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, ""));
}

/** Liste des langues : chaque messages/xx.json (hors fichiers commençant par « _ »). */
export function locales() {
  return readdirSync(messagesDir)
    .filter((f) => /^[a-z]{2}\.json$/.test(f))
    .map((f) => f.replace(".json", ""))
    .sort((a, b) => (a === reference ? -1 : b === reference ? 1 : a.localeCompare(b)));
}

/** Aplatit un arbre de messages : { a: { b: ["x"] } } -> { "a.b.0": "x" }. */
export function flatten(value, prefix = "", out = {}) {
  if (Array.isArray(value)) {
    value.forEach((v, i) => flatten(v, prefix ? `${prefix}.${i}` : String(i), out));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else {
    out[prefix] = value;
  }
  return out;
}

export function placeholders(text) {
  return [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

export function loadFlat(locale) {
  return flatten(readJson(join(messagesDir, `${locale}.json`)));
}

export const reviewFile = join(messagesDir, "_review.json");
