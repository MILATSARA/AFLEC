"use server";

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { site } from "@/config/site";
import { isLocale, routing, type Locale } from "@/i18n/routing";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSessionClient } from "@/lib/supabase/server";
import { notify, notifyAdmin } from "@/lib/notify";
import { loginLinkMail } from "@/lib/resend/templates-portal";
import { getClientSession } from "@/lib/portal/server/session";
import { parseOtpType } from "@/lib/portal/otp";
import { announceClientLotAction } from "@/lib/portal/server/projects";

const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
const uuid = z.uuid();
const loc = (raw: FormDataEntryValue | null): Locale => (typeof raw === "string" && isLocale(raw) ? raw : routing.defaultLocale);
const MAX_LINKS_PER_HOUR = 3;

/**
 * Demande de lien de connexion. La réponse est la même que l'adresse soit connue ou non (pas d'énumération) ;
 * le lien est généré par le serveur et envoyé par NOS e-mails (langue, journal, mode prévisualisation).
 */
export async function requestLoginAction(formData: FormData) {
  const locale = loc(formData.get("locale"));
  const parsed = emailSchema.safeParse(formData.get("email"));
  if (!parsed.success) redirect(`/${locale}/espace/connexion?e=email`);
  const email = parsed.data;
  const robot = String(formData.get("website") ?? "") !== "";

  if (!robot) {
    after(async () => {
      const db = createAdminClient();
      const { data: client } = await db.from("clients").select("id").eq("email", email).maybeSingle();
      if (!client) return;
      const since = new Date(Date.now() - 3_600_000).toISOString();
      const { count } = await db
        .from("notification_log")
        .select("id", { count: "exact", head: true })
        .eq("kind", "login_link")
        .eq("to_email", email)
        .gt("created_at", since);
      if ((count ?? 0) >= MAX_LINKS_PER_HOUR) return;
      const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email });
      const hashed = data?.properties?.hashed_token;
      if (error || !hashed) return;
      const type = parseOtpType(data.properties.verification_type);
      const url = `${site.url}/${locale}/espace/callback?token_hash=${encodeURIComponent(hashed)}&type=${type}`;
      await notify({ kind: "login_link", entityId: randomUUID(), to: email, locale, mail: loginLinkMail(locale, url) });
    });
  }
  redirect(`/${locale}/espace/connexion?sent=1`);
}

/**
 * Ouverture de la session. Le lien de l'e-mail mène à une page avec un bouton : la vérification (qui consomme le
 * jeton) n'a lieu qu'au clic, jamais à l'ouverture du lien (les antivirus de messagerie ouvrent les liens).
 */
export async function confirmLoginAction(formData: FormData) {
  const locale = loc(formData.get("locale"));
  const tokenHash = String(formData.get("token_hash") ?? "");
  if (!/^[A-Za-z0-9_-]{16,200}$/.test(tokenHash)) redirect(`/${locale}/espace/connexion?e=expired`);
  const supabase = await createSessionClient();
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: parseOtpType(formData.get("type")) });
  if (error) redirect(`/${locale}/espace/connexion?e=expired`);
  redirect(`/${locale}/espace`);
}

export async function signOutAction(formData: FormData) {
  const locale = loc(formData.get("locale"));
  const supabase = await createSessionClient();
  await supabase.auth.signOut();
  redirect(`/${locale}/espace/connexion`);
}

function back(locale: Locale, flash: string, anchor = ""): never {
  revalidatePath(`/${locale}/espace`);
  redirect(`/${locale}/espace?flash=${flash}${anchor}`);
}

/** Le lot doit être visible par la session du client (RLS) : sinon il ne lui appartient pas. */
async function ownedLot(lotId: string) {
  const session = await getClientSession();
  if (!session) return null;
  const { data } = await session.db.from("deliverable_lots").select("id,status").eq("id", lotId).maybeSingle();
  return data ? { session, lot: data } : null;
}

export async function validateLotAction(formData: FormData) {
  const locale = loc(formData.get("locale"));
  const lotId = String(formData.get("lotId") ?? "");
  if (!uuid.safeParse(lotId).success) redirect(`/${locale}/espace`);
  const owned = await ownedLot(lotId);
  if (!owned) redirect(`/${locale}/espace/connexion`);
  const { error } = await createAdminClient().rpc("validate_lot", { p_lot_id: lotId, p_actor: `client:${owned.session.client.email}` });
  if (error) back(locale, "error");
  after(() => announceClientLotAction(lotId, "valide"));
  back(locale, "validated", `#lot-${lotId}`);
}

const feedbackSchema = z.string().trim().min(5).max(2000);

export async function requestCorrectionAction(formData: FormData) {
  const locale = loc(formData.get("locale"));
  const lotId = String(formData.get("lotId") ?? "");
  if (!uuid.safeParse(lotId).success) redirect(`/${locale}/espace`);
  const feedback = feedbackSchema.safeParse(formData.get("feedback"));
  if (!feedback.success) back(locale, "feedback", `#lot-${lotId}`);
  const owned = await ownedLot(lotId);
  if (!owned) redirect(`/${locale}/espace/connexion`);
  const { error } = await createAdminClient().rpc("request_lot_correction", {
    p_lot_id: lotId,
    p_feedback: feedback.data,
    p_actor: `client:${owned.session.client.email}`,
  });
  if (error) back(locale, "error");
  after(() => announceClientLotAction(lotId, "a_corriger", feedback.data));
  back(locale, "corrected", `#lot-${lotId}`);
}

const messageSchema = z.string().trim().min(1).max(4000);
const MAX_MESSAGES_PER_HOUR = 20;

export async function postMessageAction(formData: FormData) {
  const locale = loc(formData.get("locale"));
  const projectId = String(formData.get("projectId") ?? "");
  if (!uuid.safeParse(projectId).success) redirect(`/${locale}/espace`);
  const body = messageSchema.safeParse(formData.get("body"));
  if (!body.success) back(locale, "message_empty", `#project-${projectId}`);
  const session = await getClientSession();
  if (!session) redirect(`/${locale}/espace/connexion`);
  const { data: project } = await session.db.from("projects").select("id,title").eq("id", projectId).maybeSingle();
  if (!project) redirect(`/${locale}/espace`);

  const db = createAdminClient();
  const since = new Date(Date.now() - 3_600_000).toISOString();
  const { count } = await db.from("messages").select("id", { count: "exact", head: true }).eq("author_id", session.user.id).gt("created_at", since);
  if ((count ?? 0) >= MAX_MESSAGES_PER_HOUR) back(locale, "rate", `#project-${projectId}`);

  const { data: message, error } = await db
    .from("messages")
    .insert({ project_id: projectId, author_id: session.user.id, author_kind: "client", body: body.data })
    .select("id")
    .single();
  if (error || !message) back(locale, "error", `#project-${projectId}`);
  after(() =>
    notifyAdmin({
      kind: "client_message",
      entityId: message.id,
      subject: `Message de ${session.client.name}`,
      lines: [`${session.client.name} a écrit dans son espace client :`, body.data],
      path: `/admin/projets/${projectId}`,
    }),
  );
  back(locale, "message_sent", `#project-${projectId}`);
}
