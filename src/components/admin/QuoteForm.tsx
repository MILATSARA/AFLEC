"use client";

import { useActionState, useMemo, useState } from "react";
import { DELIVERY_MAX_DAYS } from "@/config/site";
import { formatMoney, lineTotal, toMinor } from "@/lib/commercial/money";
import type { DraftIssue } from "@/lib/commercial/quote";
import { saveDraftAction, type DraftState } from "@/app/(admin)/admin/devis/actions";

export interface CatalogEntry {
  code: string;
  name: { fr?: string; en?: string; mg?: string };
  priceMga: number | null;
  deliveryDays: number;
}

export interface LineDefault {
  serviceCode: string | null;
  labelFr: string;
  labelEn: string;
  labelMg: string;
  qty: number;
  unitPrice: number;
  lotNo: number;
  deliveryDays: number;
}

export interface QuoteFormDefaults {
  id?: string;
  leadId?: string;
  clientName: string;
  clientEmail: string;
  clientOrganisation: string;
  clientPhone: string;
  clientCountry: string;
  currency: "MGA" | "EUR";
  locale: "fr" | "en" | "mg";
  validUntil: string;
  notes: string;
  lines: LineDefault[];
}

const issueText: Record<DraftIssue, string> = {
  delivery_days_exceeds_max: `Une ligne dépasse ${DELIVERY_MAX_DAYS} jours : découpez-la en lots de ${DELIVERY_MAX_DAYS} jours maximum.`,
  lots_not_contiguous: "Les lots doivent être numérotés 1, 2, 3… sans trou.",
  validity_in_past: "La date de validité est déjà passée.",
  total_zero: "Le total du devis doit être supérieur à zéro.",
  invalid: "Formulaire incomplet ou invalide : vérifiez le client, l'e-mail, les quantités, les prix et les lots.",
};

const field = "mt-1 w-full rounded border border-line bg-white px-3 py-2";
const initial: DraftState = { issues: [] };

const emptyLine = (lotNo: number): LineDefault => ({
  serviceCode: null,
  labelFr: "",
  labelEn: "",
  labelMg: "",
  qty: 1,
  unitPrice: 0,
  lotNo,
  deliveryDays: DELIVERY_MAX_DAYS,
});

export function QuoteForm({ defaults, catalog }: { defaults: QuoteFormDefaults; catalog: CatalogEntry[] }) {
  const [state, action, pending] = useActionState(saveDraftAction, initial);
  const [lines, setLines] = useState<LineDefault[]>(defaults.lines.length ? defaults.lines : [emptyLine(1)]);
  const [currency, setCurrency] = useState(defaults.currency);

  const total = useMemo(() => {
    try {
      return lines.reduce((s, l) => s + lineTotal(Number(l.qty) || 0.01, toMinor(Number(l.unitPrice) || 0)), 0);
    } catch {
      return 0;
    }
  }, [lines]);

  const update = (i: number, patch: Partial<LineDefault>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  function addFromCatalog(code: string) {
    const s = catalog.find((c) => c.code === code);
    if (!s) return;
    const nextLot = Math.max(0, ...lines.map((l) => l.lotNo)) + 1;
    setLines((ls) => [
      ...ls,
      {
        serviceCode: s.code,
        labelFr: s.name.fr ?? s.code,
        labelEn: s.name.en ?? "",
        labelMg: s.name.mg ?? "",
        qty: 1,
        unitPrice: currency === "MGA" ? (s.priceMga ?? 0) : 0,
        lotNo: nextLot,
        deliveryDays: Math.min(DELIVERY_MAX_DAYS, s.deliveryDays),
      },
    ]);
  }

  return (
    <form action={action} className="space-y-6">
      {defaults.id ? <input type="hidden" name="id" value={defaults.id} /> : null}
      {defaults.leadId ? <input type="hidden" name="leadId" value={defaults.leadId} /> : null}
      <input type="hidden" name="items" value={JSON.stringify(lines)} />

      {state.issues.length ? (
        <div role="alert" className="rounded border border-ochre bg-white p-3 text-sm">
          <ul className="list-disc pl-5">
            {state.issues.map((i) => (
              <li key={i}>{issueText[i]}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-lg font-semibold">Client</legend>
        <div>
          <label htmlFor="clientName">Nom *</label>
          <input id="clientName" name="clientName" required defaultValue={defaults.clientName} className={field} />
        </div>
        <div>
          <label htmlFor="clientEmail">E-mail *</label>
          <input id="clientEmail" name="clientEmail" type="email" required defaultValue={defaults.clientEmail} className={field} />
        </div>
        <div>
          <label htmlFor="clientOrganisation">Organisation</label>
          <input id="clientOrganisation" name="clientOrganisation" defaultValue={defaults.clientOrganisation} className={field} />
        </div>
        <div>
          <label htmlFor="clientPhone">Téléphone</label>
          <input id="clientPhone" name="clientPhone" defaultValue={defaults.clientPhone} className={field} />
        </div>
        <div>
          <label htmlFor="clientCountry">Pays</label>
          <input id="clientCountry" name="clientCountry" defaultValue={defaults.clientCountry} className={field} />
        </div>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-3">
        <legend className="mb-2 text-lg font-semibold">Devis</legend>
        <div>
          <label htmlFor="currency">Monnaie</label>
          <select id="currency" name="currency" value={currency} onChange={(e) => setCurrency(e.target.value as "MGA" | "EUR")} className={field}>
            <option value="MGA">Ariary (Ar)</option>
            <option value="EUR">Euro (€)</option>
          </select>
        </div>
        <div>
          <label htmlFor="locale">Langue du client</label>
          <select id="locale" name="locale" defaultValue={defaults.locale} className={field}>
            <option value="fr">Français</option>
            <option value="en">English</option>
            <option value="mg">Malagasy (ébauche)</option>
          </select>
        </div>
        <div>
          <label htmlFor="validUntil">Valable jusqu&apos;au</label>
          <input id="validUntil" name="validUntil" type="date" defaultValue={defaults.validUntil} className={field} />
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-lg font-semibold">Lignes et lots</legend>
        <p className="text-sm text-muted">
          Chaque ligne a un délai de {DELIVERY_MAX_DAYS} jours au plus. Un projet plus long se découpe en lots numérotés 1, 2, 3… ; le lot
          suivant démarre à la livraison validée du précédent.
        </p>
        <div className="mt-3 space-y-4">
          {lines.map((l, i) => (
            <div key={i} className="rounded border border-line bg-white p-3">
              <div className="grid gap-3 sm:grid-cols-6">
                <div className="sm:col-span-3">
                  <label htmlFor={`lf-${i}`}>Libellé (français) *</label>
                  <input id={`lf-${i}`} value={l.labelFr} onChange={(e) => update(i, { labelFr: e.target.value })} className={field} />
                </div>
                <div>
                  <label htmlFor={`q-${i}`}>Quantité</label>
                  <input id={`q-${i}`} inputMode="decimal" value={l.qty} onChange={(e) => update(i, { qty: e.target.value as unknown as number })} className={field} />
                </div>
                <div>
                  <label htmlFor={`p-${i}`}>Prix unitaire ({currency === "MGA" ? "Ar" : "€"})</label>
                  <input id={`p-${i}`} inputMode="decimal" value={l.unitPrice} onChange={(e) => update(i, { unitPrice: e.target.value as unknown as number })} className={field} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor={`lot-${i}`}>Lot</label>
                    <input id={`lot-${i}`} inputMode="numeric" value={l.lotNo} onChange={(e) => update(i, { lotNo: e.target.value as unknown as number })} className={field} />
                  </div>
                  <div>
                    <label htmlFor={`d-${i}`}>Jours</label>
                    <input
                      id={`d-${i}`}
                      inputMode="numeric"
                      value={l.deliveryDays}
                      onChange={(e) => update(i, { deliveryDays: e.target.value as unknown as number })}
                      aria-invalid={Number(l.deliveryDays) > DELIVERY_MAX_DAYS}
                      className={field}
                    />
                  </div>
                </div>
              </div>
              {Number(l.deliveryDays) > DELIVERY_MAX_DAYS ? (
                <p role="alert" className="mt-2 text-sm text-red-700">
                  {DELIVERY_MAX_DAYS} jours au maximum par ligne : découpez en lots.
                </p>
              ) : null}
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer">Libellés en anglais et en malagasy (facultatif)</summary>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor={`le-${i}`}>English</label>
                    <input id={`le-${i}`} value={l.labelEn} onChange={(e) => update(i, { labelEn: e.target.value })} className={field} />
                  </div>
                  <div>
                    <label htmlFor={`lm-${i}`}>Malagasy</label>
                    <input id={`lm-${i}`} value={l.labelMg} onChange={(e) => update(i, { labelMg: e.target.value })} className={field} />
                  </div>
                </div>
              </details>
              <button
                type="button"
                onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : ls))}
                disabled={lines.length === 1}
                className="mt-2 text-sm underline disabled:opacity-40"
              >
                Retirer cette ligne
              </button>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => setLines((ls) => [...ls, emptyLine(Math.max(0, ...ls.map((x) => Number(x.lotNo) || 0)) + 1)])} className="rounded border border-ink px-3 py-2 text-sm font-semibold">
            Ajouter une ligne libre
          </button>
          <label className="text-sm">
            <span className="mr-2">Ajouter un forfait du catalogue :</span>
            <select
              value=""
              onChange={(e) => {
                addFromCatalog(e.target.value);
                e.target.value = "";
              }}
              className="rounded border border-line bg-white px-2 py-2"
            >
              <option value="">Choisir…</option>
              {catalog.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name.fr ?? c.code}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="mt-4 text-right text-lg font-bold" aria-live="polite">
          Total : {formatMoney(total, currency, "fr")}
        </p>
      </fieldset>

      <div>
        <label htmlFor="notes">Remarques (affichées sur le devis)</label>
        <textarea id="notes" name="notes" rows={3} maxLength={2000} defaultValue={defaults.notes} className={field} />
      </div>

      <button type="submit" disabled={pending} className="rounded bg-ink px-5 py-3 font-semibold text-paper disabled:opacity-60">
        {pending ? "Enregistrement…" : defaults.id ? "Enregistrer le brouillon" : "Créer le brouillon"}
      </button>
    </form>
  );
}
