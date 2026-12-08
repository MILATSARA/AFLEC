"use client";

import { useActionState } from "react";
import { savePost, type PostFormState } from "@/app/(admin)/admin/ressources/actions";
import { LangTabs } from "./LangTabs";

export interface PostEditorValues {
  id?: string;
  slug: string;
  status: "brouillon" | "publie";
  tags: string;
  title: Record<string, string>;
  excerpt: Record<string, string>;
  body: Record<string, string>;
}

const field = "mt-1 block w-full rounded border border-line bg-white px-3 py-2";
const initialState: PostFormState = {};

export function PostEditor({ post }: { post: PostEditorValues }) {
  const [state, action, pending] = useActionState(savePost, initialState);
  return (
    <form action={action} className="space-y-6">
      {post.id ? <input type="hidden" name="id" value={post.id} /> : null}
      {state.error ? (
        <p role="alert" className="rounded border border-ochre bg-white p-3 text-sm">{state.error}</p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <label htmlFor="slug" className="font-semibold">Identifiant d&apos;URL (slug)</label>
          <input id="slug" name="slug" required defaultValue={post.slug} pattern="[a-z0-9]+(-[a-z0-9]+)*" className={field} />
          <p className="mt-1 text-sm text-muted">Lettres minuscules, chiffres et tirets. Exemple : suivi-evaluation-bases.</p>
        </div>
        <div>
          <label htmlFor="status" className="font-semibold">Statut</label>
          <select id="status" name="status" defaultValue={post.status} className={field}>
            <option value="brouillon">Brouillon</option>
            <option value="publie">Publié</option>
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="tags" className="font-semibold">Étiquettes (séparées par des virgules)</label>
        <input id="tags" name="tags" defaultValue={post.tags} className={field} />
      </div>

      <LangTabs
        initial={{ title: post.title, excerpt: post.excerpt, body: post.body }}
        fields={[
          { name: "title", label: "Titre", kind: "input", maxLength: 200 },
          { name: "excerpt", label: "Résumé", kind: "textarea", rows: 3, maxLength: 500 },
          { name: "body", label: "Texte (Markdown)", kind: "markdown", rows: 18, maxLength: 60000 },
        ]}
      />

      <button type="submit" disabled={pending} className="rounded bg-ink px-5 py-3 font-semibold text-paper disabled:opacity-60">
        {pending ? "Enregistrement…" : "Enregistrer"}
      </button>
    </form>
  );
}
