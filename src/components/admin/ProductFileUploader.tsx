"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { prepareProductUploadAction, registerProductFileAction } from "@/app/(admin)/admin/boutique/actions";

const MAX_BYTES = 50 * 1024 * 1024;

/**
 * Dépôt d'un fichier de produit : téléversement direct vers le stockage PRIVÉ avec un jeton signé à usage unique,
 * puis enregistrement par le serveur. Aucun fichier n'est jamais servi par une URL publique.
 */
export function ProductFileUploader({ productId }: { productId: string }) {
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
    const prep = await prepareProductUploadAction(productId, file.name, file.size);
    if (!prep.ok) {
      setBusy(false);
      return setMessage("Envoi refusé (20 fichiers au plus par produit).");
    }
    const up = await createClient(url, anon, { auth: { persistSession: false } }).storage.from("products").uploadToSignedUrl(prep.path, prep.token, file);
    if (up.error) {
      setBusy(false);
      return setMessage("Échec du téléversement.");
    }
    const reg = await registerProductFileAction(productId, prep.path, file.name, file.size);
    setBusy(false);
    setMessage(reg.ok ? "Fichier ajouté au produit." : "Fichier non enregistré.");
    if (input.current) input.current.value = "";
    router.refresh();
  }

  return (
    <div className="mt-3">
      <label htmlFor="product-file" className="text-sm font-semibold">Ajouter un fichier (50 Mo au plus)</label>
      <input
        id="product-file"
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
