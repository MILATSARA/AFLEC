"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { prepareReportUploadAction, registerReportAction } from "@/app/(admin)/admin/abonnements/actions";

const MAX_BYTES = 50 * 1024 * 1024;

/**
 * Dépôt du rapport mensuel : téléversement direct vers le stockage privé avec un jeton signé à usage unique,
 * puis enregistrement par le serveur (qui prévient le client par e-mail).
 */
export function ReportUploader({ reportId, replace = false }: { reportId: string; replace?: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function upload(file: File) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) return setMessage("Stockage non configuré.");
    if (file.size > MAX_BYTES) return setMessage("Fichier trop lourd (50 Mo au plus).");
    setBusy(true);
    setMessage("");
    const prep = await prepareReportUploadAction(reportId, file.name, file.size);
    if (!prep.ok) {
      setBusy(false);
      return setMessage("Envoi refusé.");
    }
    const up = await createClient(url, anon, { auth: { persistSession: false } }).storage.from("reports").uploadToSignedUrl(prep.path, prep.token, file);
    if (up.error) {
      setBusy(false);
      return setMessage("Échec du téléversement.");
    }
    const reg = await registerReportAction(reportId, prep.path);
    setBusy(false);
    setMessage(reg.ok ? "Rapport déposé, client prévenu." : "Rapport non enregistré.");
    if (input.current) input.current.value = "";
    router.refresh();
  }

  return (
    <div className="mt-1">
      <label htmlFor={`rep-${reportId}`} className="text-sm font-semibold">{replace ? "Remplacer le rapport" : "Déposer le rapport"} (50 Mo au plus)</label>
      <input
        id={`rep-${reportId}`}
        ref={input}
        type="file"
        disabled={busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void upload(f);
        }}
        className="mt-1 block w-full rounded border border-line bg-white px-3 py-2"
      />
      {busy ? <p role="status" className="mt-1 text-sm">Téléversement en cours…</p> : null}
      {message ? <p role="status" className="mt-1 text-sm">{message}</p> : null}
    </div>
  );
}
