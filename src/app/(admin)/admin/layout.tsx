import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createSessionClient, getAdminUser } from "@/lib/supabase/server";
import "../../globals.css";

export const metadata: Metadata = {
  title: "Administration AFLEC",
  robots: { index: false, follow: false },
};

async function signOut() {
  "use server";
  const supabase = await createSessionClient();
  await supabase.auth.signOut();
  redirect("/admin/login");
}

const links = [
  { href: "/admin", label: "Demandes" },
  { href: "/admin/devis", label: "Devis" },
  { href: "/admin/contrats", label: "Contrats" },
  { href: "/admin/paiements", label: "Paiements" },
  { href: "/admin/abonnements", label: "Abonnements" },
  { href: "/admin/boutique", label: "Boutique" },
  { href: "/admin/projets", label: "Projets" },
  { href: "/admin/clients", label: "Clients" },
  { href: "/admin/ressources", label: "Ressources" },
  { href: "/admin/newsletter", label: "Newsletter" },
  { href: "/admin/reglages", label: "Réglages" },
] as const;

export default async function AdminRoot({ children }: { children: React.ReactNode }) {
  const admin = await getAdminUser();
  return (
    <html lang="fr">
      <body>
        {admin ? (
          <header className="border-b border-line bg-white">
            <nav aria-label="Administration" className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-5 gap-y-1 px-4 py-3 text-sm">
              <strong className="font-display">AFLEC admin</strong>
              {links.map((l) => (
                <Link key={l.href} href={l.href} className="py-1 text-muted hover:text-ink">
                  {l.label}
                </Link>
              ))}
              <form action={signOut} className="ml-auto">
                <button type="submit" className="underline">Se déconnecter</button>
              </form>
            </nav>
          </header>
        ) : null}
        <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
      </body>
    </html>
  );
}
