"use client";

import { useFormStatus } from "react-dom";

/** Bouton d'envoi : désactivé pendant l'action serveur pour éviter les doubles clics. */
export function SubmitButton({
  children,
  pendingLabel,
  className = "rounded bg-ink px-5 py-3 font-semibold text-paper",
}: {
  children: React.ReactNode;
  pendingLabel?: string;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-disabled={pending} className={`min-h-11 disabled:opacity-60 ${className}`}>
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}
