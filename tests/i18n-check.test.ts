import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";

const script = join(__dirname, "..", "scripts", "i18n-check.mjs");
const dirs: string[] = [];

function run(files: Record<string, unknown>, dir?: string) {
  const d = dir ?? mkdtempSync(join(tmpdir(), "aflec-i18n-"));
  dirs.push(d);
  for (const [name, content] of Object.entries(files)) writeFileSync(join(d, name), JSON.stringify(content));
  return spawnSync(process.execPath, [script], { env: { ...process.env, I18N_MESSAGES_DIR: d }, encoding: "utf8" });
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

const fr = { a: "Bonjour {name}", b: { c: "Salut", d: ["x", "y"] } };
const review = (keys: string[]) => ({ mg: { reviewed: [], unreviewed: keys } });
const keys = ["a", "b.c", "b.d.0", "b.d.1"];

describe("pnpm i18n:check", () => {
  it("passe quand les trois langues sont identiques en structure", () => {
    const r = run({
      "fr.json": fr,
      "en.json": { a: "Hello {name}", b: { c: "Hi", d: ["x", "y"] } },
      "mg.json": { a: "Manao ahoana {name}", b: { c: "Salama", d: ["x", "y"] } },
      "_review.json": review(keys),
    });
    expect(r.status).toBe(0);
  });

  it("échoue si une clé manque", () => {
    const r = run({
      "fr.json": fr,
      "en.json": { a: "Hello {name}", b: { c: "Hi" } },
      "mg.json": fr,
      "_review.json": review(keys),
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/clé manquante : b\.d\.0/);
  });

  it("échoue si une variable diffère ou si une valeur est vide", () => {
    const r = run({
      "fr.json": fr,
      "en.json": { a: "Hello {nom}", b: { c: "", d: ["x", "y"] } },
      "mg.json": fr,
      "_review.json": review(keys),
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/variables différentes pour a/);
    expect(r.stderr).toMatch(/valeur vide/);
  });

  it("échoue si une clé mg n'est pas suivie dans _review.json", () => {
    const r = run({
      "fr.json": fr,
      "en.json": fr,
      "mg.json": fr,
      "_review.json": review(["a"]),
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/_review\.json ne suit pas 3 clé/);
  });

  it("passe sur les vrais messages du dépôt", () => {
    const r = spawnSync(process.execPath, [script], { encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
  });
});
