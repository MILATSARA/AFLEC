"use client";

import { useState, type ReactNode } from "react";
import { Markdown } from "@/components/Markdown";

export const ADMIN_LANGS = [
  { code: "fr", label: "Français" },
  { code: "en", label: "English" },
  { code: "mg", label: "Malagasy" },
] as const;

type Values = Record<string, Record<string, string>>;

const field = "mt-1 block w-full rounded border border-line bg-white px-3 py-2";

/**
 * Trois onglets de langue (fr, en, mg). Tous les champs restent dans le formulaire (panneaux masqués,
 * pas supprimés), donc tout est envoyé à l'enregistrement. Le texte peut être prévisualisé en Markdown.
 */
export function LangTabs({
  fields,
  initial,
  afterBody,
}: {
  fields: { name: string; label: string; kind: "input" | "textarea" | "markdown"; rows?: number; maxLength?: number }[];
  initial: Values;
  afterBody?: ReactNode;
}) {
  const [active, setActive] = useState<(typeof ADMIN_LANGS)[number]["code"]>("fr");
  const [values, setValues] = useState<Values>(initial);
  const [preview, setPreview] = useState(false);

  const set = (name: string, lang: string, value: string) =>
    setValues((v) => ({ ...v, [name]: { ...v[name], [lang]: value } }));

  return (
    <div>
      <div role="tablist" aria-label="Langue" className="flex gap-1 border-b border-line">
        {ADMIN_LANGS.map((l) => (
          <button
            key={l.code}
            type="button"
            role="tab"
            id={`tab-${l.code}`}
            aria-selected={active === l.code}
            aria-controls={`panel-${l.code}`}
            onClick={() => setActive(l.code)}
            className={`rounded-t px-4 py-2 text-sm font-semibold ${
              active === l.code ? "bg-ink text-paper" : "text-muted hover:text-ink"
            }`}
          >
            {l.label}
            {fields.some((f) => values[f.name]?.[l.code]?.trim()) ? " ●" : ""}
          </button>
        ))}
      </div>
      {ADMIN_LANGS.map((l) => (
        <div
          key={l.code}
          role="tabpanel"
          id={`panel-${l.code}`}
          aria-labelledby={`tab-${l.code}`}
          hidden={active !== l.code}
          lang={l.code}
          className="space-y-4 pt-4"
        >
          {fields.map((f) => {
            const id = `${f.name}_${l.code}`;
            const value = values[f.name]?.[l.code] ?? "";
            return (
              <div key={id}>
                <div className="flex items-center justify-between">
                  <label htmlFor={id} className="font-semibold">{f.label}</label>
                  {f.kind === "markdown" ? (
                    <button type="button" onClick={() => setPreview((p) => !p)} className="text-sm underline">
                      {preview ? "Modifier" : "Aperçu"}
                    </button>
                  ) : null}
                </div>
                {f.kind === "input" ? (
                  <input id={id} name={id} value={value} maxLength={f.maxLength} onChange={(e) => set(f.name, l.code, e.target.value)} className={field} />
                ) : (
                  <>
                    <textarea
                      id={id}
                      name={id}
                      value={value}
                      rows={f.rows ?? 4}
                      maxLength={f.maxLength}
                      hidden={f.kind === "markdown" && preview}
                      onChange={(e) => set(f.name, l.code, e.target.value)}
                      className={`${field} ${f.kind === "markdown" ? "font-mono text-sm" : ""}`}
                    />
                    {f.kind === "markdown" && preview ? (
                      <div className="mt-1 min-h-40 rounded border border-line bg-white p-4" aria-live="polite">
                        {value.trim() ? <Markdown>{value}</Markdown> : <p className="text-muted">Rien à afficher.</p>}
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            );
          })}
          {afterBody}
        </div>
      ))}
    </div>
  );
}
