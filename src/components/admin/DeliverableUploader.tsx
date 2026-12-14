"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { prepareUploadAction, registerUploadAction } from "@/app/(admin)/admin/projets/actions";

const MAX_BYTES = 50 * 1024 * 1024;

/**
 * Dépôt de livrables : le navigateur téléverse directement vers le stockage privé avec un jeton signé à usage
 * unique (les fonctions Vercel plafonnent à 4,5 Mo par requête), puis le serveur enregistre le fichier.
 */
export function DeliverableUploader({ lotId }: { lotId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<string[]>([]);

  async function upload(files: File[]) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) return setMessages(["Stockage non configuré."]);
    const storage = createClient(url, anon, { auth: { persistSession: false } }).storage.from("deliverables");
    const out: string[] = [];
    setBusy(true);
    for (const file of files) {
      if (file.size > MAX_BYTES) {
        out.push(`${file.name} : fichier trop lourd (50 Mo au plus).`);
        continue;
      }
      const prep = await prepareUploadAction(lotId, file.name, file.size);
      if (!prep.ok) {
        out.push(`${file.name} : envoi refusé.`);
        continue;
      }
      const up = await storage.uploadToSignedUrl(prep.path, prep.token, file);
      if (up.error) {
        out.push(`${file.name} : échec du téléversement.`);
        continue;
      }
      const reg = await registerUploadAction(lotId, prep.path, file.name);
      out.push(reg.ok ? `${file.name} : déposé.` : `${file.name} : non enregistré.`);
    }
    setBusy(false);
    setMessages(out);
    if (input.current) input.current.value = "";
    router.refresh();
  }

  return (
    <div className="mt-2">
      <label htmlFor={`up-${lotId}`} className="text-sm font-semibold">Déposer des fichiers (50 Mo au plus chacun)</label>
      <input
        id={`up-${lotId}`}
        ref={input}
        type="file"
        multiple
        disabled={busy}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) void upload(files);
        }}
        className="mt-1 block w-full rounded border border-line bg-white px-3 py-2"
      />
      {busy ? <p role="status" className="mt-1 text-sm">Téléversement en cours…</p> : null}
      {messages.length > 0 ? (
        <ul role="status" className="mt-1 space-y-0.5 text-sm">
          {messages.map((m) => <li key={m}>{m}</li>)}
        </ul>
      ) : null}
    </div>
  );
}
