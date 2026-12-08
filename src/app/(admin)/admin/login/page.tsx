import { createSessionClient } from "@/lib/supabase/server";

async function sendLink(formData: FormData) {
  "use server";
  const email = String(formData.get("email") ?? "").trim();
  if (email) {
    const supabase = await createSessionClient();
    const base = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
    // shouldCreateUser: false → seuls les comptes existants reçoivent un lien.
    await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: `${base}/admin/callback` },
    });
  }
  // Réponse identique dans tous les cas : ne révèle pas si l'adresse est admin.
  const { redirect } = await import("next/navigation");
  redirect("/admin/login?sent=1");
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  return (
    <div className="max-w-sm">
      <h1 className="text-2xl font-bold">Connexion</h1>
      {sent ? (
        <p role="status" className="mt-4">Si cette adresse est autorisée, un lien de connexion vient d&apos;être envoyé.</p>
      ) : (
        <form action={sendLink} className="mt-4 space-y-3">
          <label htmlFor="email">E-mail</label>
          <input id="email" name="email" type="email" required className="w-full rounded border border-line bg-white px-3 py-2" />
          <button className="rounded bg-ink px-4 py-2 font-semibold text-paper">Recevoir le lien</button>
        </form>
      )}
    </div>
  );
}
