"use client";

import { useActionState } from "react";
import { sendQuoteAction, type SendState } from "@/app/(admin)/admin/devis/actions";

const initial: SendState = { status: "idle" };

/** Envoi réel d'un devis : rien ne part sans la case de confirmation. Le lien n'est affiché qu'une fois. */
export function SendQuoteForm({ id, email, mode }: { id: string; email: string; mode: "send" | "resend" }) {
  const [state, action, pending] = useActionState(sendQuoteAction, initial);
  return (
    <form action={action} className="space-y-3 rounded border border-line bg-white p-4">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="mode" value={mode} />
      <h2 className="font-semibold">{mode === "send" ? "Envoyer le devis au client" : "Renvoyer le devis (nouveau lien)"}</h2>
      <p className="text-sm text-muted">
        {mode === "send"
          ? "Un e-mail réel est envoyé au client avec un lien personnel. Après l'envoi, le devis n'est plus modifiable."
          : "L'ancien lien cesse de fonctionner ; un e-mail réel est envoyé avec le nouveau."}
      </p>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="confirm" className="mt-1" />
        <span>
          Je confirme l&apos;envoi réel à <strong>{email}</strong>.
        </span>
      </label>
      {state.status === "error" ? (
        <p role="alert" className="rounded border border-ochre p-2 text-sm">
          {state.error}
        </p>
      ) : null}
      {state.status === "sent" ? (
        <div role="status" className="rounded border border-grow p-3 text-sm">
          <p>{state.mailed ? "E-mail envoyé au client." : "Le devis est envoyé, mais l'e-mail n'a pas pu partir : transmettez le lien vous-même."}</p>
          <p className="mt-2 font-semibold">Lien du devis (affiché une seule fois) :</p>
          <p className="break-all font-mono text-xs">{state.url}</p>
        </div>
      ) : null}
      <button type="submit" disabled={pending} className="rounded bg-ink px-4 py-2 font-semibold text-paper disabled:opacity-60">
        {pending ? "Envoi…" : mode === "send" ? "Envoyer" : "Renvoyer"}
      </button>
    </form>
  );
}
