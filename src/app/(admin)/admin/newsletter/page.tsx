import { redirect } from "next/navigation";
import { getAdminUser } from "@/lib/supabase/server";
import { pickLocalized } from "@/lib/posts";
import { CampaignForm } from "@/components/admin/CampaignForm";
import { REAL_SEND_PHRASE } from "@/lib/newsletter";

export default async function AdminNewsletter() {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");

  const [{ data: subs }, { data: campaigns }] = await Promise.all([
    admin.supabase.from("newsletter_subscribers").select("confirmed_at,unsubscribed_at"),
    admin.supabase
      .from("newsletter_campaigns")
      .select("id,subject,mode,recipients,sent_at")
      .order("sent_at", { ascending: false })
      .limit(20),
  ]);
  const rows = subs ?? [];
  const confirmed = rows.filter((s) => s.confirmed_at && !s.unsubscribed_at).length;
  const pending = rows.filter((s) => !s.confirmed_at && !s.unsubscribed_at).length;
  const unsubscribed = rows.filter((s) => s.unsubscribed_at).length;

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold">Newsletter</h1>
      <p className="mt-2 text-sm text-muted">
        Aucun envoi automatique : chaque envoi est lancé ici, à la main. L&apos;envoi réel exige une confirmation explicite.
      </p>
      <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
        <div className="rounded border border-line bg-white p-3"><dt className="text-muted">Confirmés</dt><dd className="text-2xl font-bold">{confirmed}</dd></div>
        <div className="rounded border border-line bg-white p-3"><dt className="text-muted">En attente de confirmation</dt><dd className="text-2xl font-bold">{pending}</dd></div>
        <div className="rounded border border-line bg-white p-3"><dt className="text-muted">Désinscrits</dt><dd className="text-2xl font-bold">{unsubscribed}</dd></div>
      </dl>

      <h2 className="mt-8 text-xl font-bold">Nouvel envoi</h2>
      <div className="mt-3">
        <CampaignForm confirmedCount={confirmed} phrase={REAL_SEND_PHRASE} />
      </div>

      <h2 className="mt-10 text-xl font-bold">Historique</h2>
      <table className="mt-3 w-full text-left text-sm">
        <thead>
          <tr className="border-b border-line"><th className="py-2">Date</th><th>Objet</th><th>Mode</th><th>Destinataires</th></tr>
        </thead>
        <tbody>
          {(campaigns ?? []).map((c) => (
            <tr key={c.id} className="border-b border-line">
              <td className="py-2">{new Date(c.sent_at).toLocaleString("fr-FR")}</td>
              <td>{pickLocalized(c.subject, "fr")?.text ?? "-"}</td>
              <td>{c.mode}</td>
              <td>{c.recipients}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {campaigns && campaigns.length === 0 ? <p className="mt-3 text-muted">Aucun envoi pour le moment.</p> : null}
    </div>
  );
}
