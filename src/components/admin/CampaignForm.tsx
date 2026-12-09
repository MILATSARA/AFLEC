"use client";

import { useActionState, useState } from "react";
import { sendCampaign, type CampaignState } from "@/app/(admin)/admin/newsletter/actions";
import { LangTabs } from "./LangTabs";

const initialState: CampaignState = { status: "idle" };
const field = "mt-1 block w-full rounded border border-line bg-white px-3 py-2";

export function CampaignForm({ confirmedCount, phrase }: { confirmedCount: number; phrase: string }) {
  const [state, action, pending] = useActionState(sendCampaign, initialState);
  const [mode, setMode] = useState<"test" | "reel">("test");

  return (
    <form action={action} className="space-y-6">
      {state.message ? (
        <p role={state.status === "error" ? "alert" : "status"} className={`rounded border bg-white p-3 text-sm ${state.status === "error" ? "border-ochre" : "border-grow"}`}>
          {state.message}
        </p>
      ) : null}

      <LangTabs
        initial={{ subject: {}, body: {} }}
        fields={[
          { name: "subject", label: "Objet", kind: "input", maxLength: 200 },
          { name: "body", label: "Texte (paragraphes séparés par une ligne vide)", kind: "textarea", rows: 12, maxLength: 20000 },
        ]}
      />

      <fieldset className="space-y-3 rounded border border-line bg-white p-4">
        <legend className="px-1 font-semibold">Mode d&apos;envoi</legend>
        <label className="flex items-start gap-2">
          <input type="radio" name="mode" value="test" checked={mode === "test"} onChange={() => setMode("test")} className="mt-1" />
          <span>
            <strong>Test</strong>
            <span className="block text-sm text-muted">Un seul message, envoyé à votre adresse d&apos;administrateur.</span>
          </span>
        </label>
        <label className="flex items-start gap-2">
          <input type="radio" name="mode" value="reel" checked={mode === "reel"} onChange={() => setMode("reel")} className="mt-1" />
          <span>
            <strong>Envoi réel</strong>
            <span className="block text-sm text-muted">
              {confirmedCount} abonné(s) confirmé(s) recevront ce message. Action irréversible.
            </span>
          </span>
        </label>
        {mode === "reel" ? (
          <div>
            <label htmlFor="confirm" className="font-semibold">
              Pour confirmer, saisissez : {phrase}
            </label>
            <input id="confirm" name="confirm" autoComplete="off" className={field} />
          </div>
        ) : (
          <input type="hidden" name="confirm" value="" />
        )}
      </fieldset>

      <button
        type="submit"
        disabled={pending}
        className={`rounded px-5 py-3 font-semibold disabled:opacity-60 ${mode === "reel" ? "bg-ochre text-ink" : "bg-ink text-paper"}`}
      >
        {pending ? "Envoi…" : mode === "reel" ? "Envoyer à tous les abonnés" : "Envoyer le test"}
      </button>
    </form>
  );
}
