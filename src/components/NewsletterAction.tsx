"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import {
  confirmSubscription,
  unsubscribe,
  type ActionResult,
} from "@/app/(site)/[locale]/newsletter/actions";

const initial: ActionResult = { status: "idle" };

/**
 * Bouton explicite de confirmation ou de désinscription : l'ouverture du lien (GET) ne change rien,
 * ce qui évite qu'un antivirus ou un aperçu de messagerie confirme à la place de la personne.
 */
export function NewsletterAction({
  kind,
  fields,
}: {
  kind: "confirm" | "unsubscribe";
  fields: Record<string, string>;
}) {
  const t = useTranslations(`newsletter.${kind}`);
  const [state, action, pending] = useActionState(kind === "confirm" ? confirmSubscription : unsubscribe, initial);

  if (state.status === "ok") {
    return (
      <p role="status" className="rounded-lg border border-grow bg-white p-4">
        {t("done")}
      </p>
    );
  }
  return (
    <form action={action} className="space-y-3">
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {state.status === "invalid" ? (
        <p role="alert" className="rounded border border-ochre bg-white p-3 text-sm">
          {t("invalid")}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="rounded bg-ink px-5 py-3 font-semibold text-paper disabled:opacity-60"
      >
        {t("button")}
      </button>
    </form>
  );
}
