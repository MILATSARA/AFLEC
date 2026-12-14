import type { Locale } from "@/i18n/routing";
import { escapeHtml, paragraphs, wrap, type Mail } from "./templates";

// Gabarits de l'abonnement AFLEC Suivi. Les textes malgaches sont des ébauches à faire relire.

const button = (url: string, label: string) =>
  `<p><a href="${escapeHtml(url)}" style="background:#14302A;color:#F7F6F1;padding:10px 16px;text-decoration:none;border-radius:4px">${escapeHtml(label)}</a></p>`;

function build(subject: string, intro: string[], cta: { url: string; label: string } | null, outro: string[]): Mail {
  const html = wrap(paragraphs(intro) + (cta ? button(cta.url, cta.label) : "") + paragraphs(outro));
  const text = [...intro, ...(cta ? [`${cta.label} : ${cta.url}`] : []), ...outro].join("\n\n");
  return { subject, html, text };
}

const NO_PENALTY: Record<Locale, string> = {
  fr: "Vous pouvez résilier à tout moment, sans pénalité : la résiliation prend effet à la fin de la période payée.",
  en: "You can cancel at any time, with no penalty: cancellation takes effect at the end of the paid period.",
  mg: "Azonao atao ny mijanona amin'ny fotoana rehetra, tsy misy sazy : tapaka rehefa vita ny vanim-potoana efa voaloa.",
};

// ---------------------------------------------------------------------------
// Souscription
// ---------------------------------------------------------------------------

export interface SubscriptionWelcomeMailData {
  name: string;
  number: string;
  invoiceNumber: string;
  amount: string;
  dueDate: string;
  /** Fin de l'essai (déjà formatée) quand un essai est offert, sinon null. */
  trialEnd: string | null;
  url: string;
}

export function subscriptionWelcomeMail(locale: Locale, d: SubscriptionWelcomeMailData): Mail {
  const cta = { url: d.url };
  if (locale === "en") {
    return build(
      `Your AFLEC Follow-up subscription (${d.number})`,
      [
        `Hello ${d.name},`,
        d.trialEnd
          ? `We have registered your subscription ${d.number}. Your free trial runs until ${d.trialEnd}; the first invoice ${d.invoiceNumber} (${d.amount}) is due on that date to continue.`
          : `We have registered your subscription ${d.number}. It starts as soon as we receive your first payment: invoice ${d.invoiceNumber}, ${d.amount}, due by ${d.dueDate}.`,
      ],
      { ...cta, label: "Follow my subscription and pay" },
      [NO_PENALTY.en, "Payment is made by mobile money or bank transfer: there is no automatic debit."],
    );
  }
  if (locale === "mg") {
    return build(
      `Ny famandrihana AFLEC Fanarahana anao (${d.number})`,
      [
        `Salama ${d.name},`,
        d.trialEnd
          ? `Voasoratra ny famandrihana ${d.number}. Maimaim-poana ny fitsapana hatramin'ny ${d.trialEnd} ; ny faktiora voalohany ${d.invoiceNumber} (${d.amount}) dia aloa amin'io daty io raha te hanohy ianao.`
          : `Voasoratra ny famandrihana ${d.number}. Manomboka izy rehefa voarainay ny fandoavam-bola voalohany : faktiora ${d.invoiceNumber}, ${d.amount}, aloa alohan'ny ${d.dueDate}.`,
      ],
      { ...cta, label: "Hanaraka ny famandrihana sy handoa" },
      [NO_PENALTY.mg, "Atao amin'ny mobile money na fanindrahindram-bola ny fandoavana : tsy misy fanalana mandeha ho azy."],
    );
  }
  return build(
    `Votre abonnement AFLEC Suivi (${d.number})`,
    [
      `Bonjour ${d.name},`,
      d.trialEnd
        ? `Nous avons enregistré votre abonnement ${d.number}. Votre essai gratuit court jusqu'au ${d.trialEnd} ; la première facture ${d.invoiceNumber} (${d.amount}) est à régler à cette date pour continuer.`
        : `Nous avons enregistré votre abonnement ${d.number}. Il démarre dès réception de votre premier paiement : facture ${d.invoiceNumber}, ${d.amount}, à régler avant le ${d.dueDate}.`,
    ],
    { ...cta, label: "Suivre mon abonnement et payer" },
    [NO_PENALTY.fr, "Le paiement se fait par mobile money ou virement : il n'y a pas de prélèvement automatique."],
  );
}

// ---------------------------------------------------------------------------
// Facture de la période suivante (J-7)
// ---------------------------------------------------------------------------

export interface SubscriptionInvoiceMailData {
  name: string;
  invoiceNumber: string;
  amount: string;
  periodEnd: string;
  from: string;
  to: string;
  dueDate: string;
  url: string;
}

export function subscriptionInvoiceMail(locale: Locale, d: SubscriptionInvoiceMailData): Mail {
  if (locale === "en") {
    return build(
      `Invoice ${d.invoiceNumber}: renewal of your AFLEC Follow-up subscription`,
      [
        `Hello ${d.name},`,
        `Your current period ends on ${d.periodEnd}. Here is invoice ${d.invoiceNumber} (${d.amount}) for the next period, from ${d.from} to ${d.to}, due by ${d.dueDate}.`,
      ],
      { url: d.url, label: "View the invoice and pay" },
      [
        "If the invoice is not paid, the subscription becomes unpaid 7 days after the due date and is suspended after 15 days: your data is kept, access to the reports is frozen, and everything resumes as soon as you pay.",
        NO_PENALTY.en,
      ],
    );
  }
  if (locale === "mg") {
    return build(
      `Faktiora ${d.invoiceNumber} : fanavaozana ny famandrihana AFLEC Fanarahana`,
      [
        `Salama ${d.name},`,
        `Vita amin'ny ${d.periodEnd} ny vanim-potoana ankehitriny. Ity ny faktiora ${d.invoiceNumber} (${d.amount}) ho an'ny vanim-potoana manaraka, manomboka ny ${d.from} hatramin'ny ${d.to}, aloa alohan'ny ${d.dueDate}.`,
      ],
      { url: d.url, label: "Hijery ny faktiora sy handoa" },
      [
        "Raha tsy voaloa ny faktiora, ho tsy voaloa ny famandrihana 7 andro aorian'ny daty farany ary hajanona 15 andro aorian'izay : voatahiry ny angonao, mijanona ny fidirana amin'ny tatitra, ary miverina rehefa mandoa ianao.",
        NO_PENALTY.mg,
      ],
    );
  }
  return build(
    `Facture ${d.invoiceNumber} : renouvellement de votre abonnement AFLEC Suivi`,
    [
      `Bonjour ${d.name},`,
      `Votre période en cours se termine le ${d.periodEnd}. Voici la facture ${d.invoiceNumber} (${d.amount}) pour la période suivante, du ${d.from} au ${d.to}, à régler avant le ${d.dueDate}.`,
    ],
    { url: d.url, label: "Voir la facture et payer" },
    [
      "Sans paiement, l'abonnement passe en « impayé » 7 jours après l'échéance, puis il est suspendu à 15 jours : vos données sont conservées, l'accès aux rapports est gelé, et tout reprend dès que vous réglez.",
      NO_PENALTY.fr,
    ],
  );
}

// ---------------------------------------------------------------------------
// Avis : impayé, suspension, clôture, fin
// ---------------------------------------------------------------------------

export type SubscriptionNoticeKind = "overdue" | "suspended" | "closed" | "ended";

export interface SubscriptionNoticeMailData {
  name: string;
  number: string;
  invoiceNumber: string;
  amount: string;
  dueDate: string;
  /** Date (formatée) à laquelle l'abonnement sera suspendu, pour l'avis d'impayé. */
  suspendOn: string;
  url: string;
}

export function subscriptionNoticeMail(locale: Locale, kind: SubscriptionNoticeKind, d: SubscriptionNoticeMailData): Mail {
  const pay = { url: d.url };
  if (locale === "en") {
    const hello = `Hello ${d.name},`;
    if (kind === "overdue")
      return build(`AFLEC Follow-up: invoice ${d.invoiceNumber} is unpaid`, [hello, `Invoice ${d.invoiceNumber} (${d.amount}) has been overdue since ${d.dueDate}. If it is not paid by ${d.suspendOn}, your subscription will be suspended.`], { ...pay, label: "Pay the invoice" }, ["If you have already paid, thank you: we will confirm your payment shortly."]);
    if (kind === "suspended")
      return build(`AFLEC Follow-up: subscription ${d.number} suspended`, [hello, `Your subscription is suspended: access to your reports is frozen, and your data is kept. It resumes automatically as soon as invoice ${d.invoiceNumber} (${d.amount}) is paid.`], { ...pay, label: "Pay the invoice" }, [NO_PENALTY.en]);
    if (kind === "closed")
      return build(`AFLEC Follow-up: subscription ${d.number} closed`, [hello, `We have closed subscription ${d.number} because the first invoice was not paid. You can subscribe again at any time.`], null, ["Thank you for your interest."]);
    return build(`AFLEC Follow-up: subscription ${d.number} ended`, [hello, `Your subscription ${d.number} has ended, as you requested. No further invoice will be issued and there is no penalty.`], null, ["Thank you for your trust. You can subscribe again at any time."]);
  }
  if (locale === "mg") {
    const hello = `Salama ${d.name},`;
    if (kind === "overdue")
      return build(`AFLEC Fanarahana : tsy voaloa ny faktiora ${d.invoiceNumber}`, [hello, `Efa lany daty hatramin'ny ${d.dueDate} ny faktiora ${d.invoiceNumber} (${d.amount}). Raha tsy voaloa alohan'ny ${d.suspendOn}, hajanona ny famandrihana.`], { ...pay, label: "Handoa ny faktiora" }, ["Raha efa nandoa ianao, misaotra : hohamafisinay tsy ho ela ny fandoavana."]);
    if (kind === "suspended")
      return build(`AFLEC Fanarahana : najanona ny famandrihana ${d.number}`, [hello, `Najanona ny famandrihana : mijanona ny fidirana amin'ny tatitra, voatahiry ny angonao. Miverina ho azy rehefa voaloa ny faktiora ${d.invoiceNumber} (${d.amount}).`], { ...pay, label: "Handoa ny faktiora" }, [NO_PENALTY.mg]);
    if (kind === "closed")
      return build(`AFLEC Fanarahana : nakatona ny famandrihana ${d.number}`, [hello, `Nakatona ny famandrihana ${d.number} satria tsy voaloa ny faktiora voalohany. Azonao atao ny mandrindra vaovao amin'ny fotoana rehetra.`], null, ["Misaotra anao nanolo-tena."]);
    return build(`AFLEC Fanarahana : vita ny famandrihana ${d.number}`, [hello, `Vita ny famandrihana ${d.number} araka ny fangatahanao. Tsy hisy faktiora hafa havoaka ary tsy misy sazy.`], null, ["Misaotra anao. Azonao atao ny mandrindra vaovao amin'ny fotoana rehetra."]);
  }
  const hello = `Bonjour ${d.name},`;
  if (kind === "overdue")
    return build(`AFLEC Suivi : la facture ${d.invoiceNumber} est impayée`, [hello, `La facture ${d.invoiceNumber} (${d.amount}) est échue depuis le ${d.dueDate}. Sans règlement avant le ${d.suspendOn}, votre abonnement sera suspendu.`], { ...pay, label: "Régler la facture" }, ["Si vous avez déjà payé, merci : nous confirmons votre paiement très prochainement."]);
  if (kind === "suspended")
    return build(`AFLEC Suivi : abonnement ${d.number} suspendu`, [hello, `Votre abonnement est suspendu : l'accès à vos rapports est gelé et vos données sont conservées. Il reprend automatiquement dès que la facture ${d.invoiceNumber} (${d.amount}) est réglée.`], { ...pay, label: "Régler la facture" }, [NO_PENALTY.fr]);
  if (kind === "closed")
    return build(`AFLEC Suivi : abonnement ${d.number} clos`, [hello, `Nous avons clos l'abonnement ${d.number} faute de paiement de la première facture. Vous pouvez souscrire de nouveau à tout moment.`], null, ["Merci de l'intérêt que vous nous portez."]);
  return build(`AFLEC Suivi : abonnement ${d.number} terminé`, [hello, `Votre abonnement ${d.number} est terminé, comme vous l'aviez demandé. Aucune nouvelle facture ne sera émise et il n'y a aucune pénalité.`], null, ["Merci de votre confiance. Vous pouvez souscrire de nouveau à tout moment."]);
}

// ---------------------------------------------------------------------------
// Paiement reçu
// ---------------------------------------------------------------------------

export interface SubscriptionPaidMailData {
  name: string;
  invoiceNumber: string;
  amount: string;
  until: string;
  /** Date limite (formatée) de remise du rapport de la période, ou null. */
  reportDue: string | null;
  /** Vrai quand le paiement lève une suspension ou un impayé. */
  resumed: boolean;
  url: string;
}

export function subscriptionPaidMail(locale: Locale, d: SubscriptionPaidMailData): Mail {
  if (locale === "en") {
    return build(
      "AFLEC Follow-up: payment received",
      [
        `Hello ${d.name},`,
        `We have received the payment for invoice ${d.invoiceNumber} (${d.amount}). Your subscription is active until ${d.until}.`,
        ...(d.resumed ? ["Your subscription has resumed and your reports are accessible again."] : []),
        ...(d.reportDue ? [`The report for this period will be delivered by ${d.reportDue} at the latest.`] : []),
      ],
      { url: d.url, label: "Open my area" },
      [],
    );
  }
  if (locale === "mg") {
    return build(
      "AFLEC Fanarahana : voaray ny fandoavam-bola",
      [
        `Salama ${d.name},`,
        `Voarainay ny fandoavam-bola ho an'ny faktiora ${d.invoiceNumber} (${d.amount}). Mavitrika ny famandrihana hatramin'ny ${d.until}.`,
        ...(d.resumed ? ["Niverina ny famandrihana ary azo idirana indray ny tatitra."] : []),
        ...(d.reportDue ? [`Ny tatitra ho an'ity vanim-potoana ity dia omena anao tsy hihoatra ny ${d.reportDue}.`] : []),
      ],
      { url: d.url, label: "Hanokatra ny toerako" },
      [],
    );
  }
  return build(
    "AFLEC Suivi : paiement reçu",
    [
      `Bonjour ${d.name},`,
      `Nous avons bien reçu le paiement de la facture ${d.invoiceNumber} (${d.amount}). Votre abonnement est actif jusqu'au ${d.until}.`,
      ...(d.resumed ? ["Votre abonnement a repris et vos rapports sont de nouveau accessibles."] : []),
      ...(d.reportDue ? [`Le rapport de cette période vous sera remis au plus tard le ${d.reportDue}.`] : []),
    ],
    { url: d.url, label: "Ouvrir mon espace" },
    [],
  );
}

// ---------------------------------------------------------------------------
// Résiliation demandée
// ---------------------------------------------------------------------------

export interface SubscriptionCancelMailData {
  name: string;
  number: string;
  /** Date (formatée) d'effet de la résiliation ; null quand elle est immédiate. */
  effective: string | null;
  url: string;
}

export function subscriptionCancelMail(locale: Locale, d: SubscriptionCancelMailData): Mail {
  if (locale === "en") {
    return build(
      `Cancellation of subscription ${d.number}`,
      [
        `Hello ${d.name},`,
        d.effective
          ? `Your cancellation is registered. Your subscription stays active until ${d.effective}, the end of the paid period; no further invoice will be issued. You can withdraw the cancellation before that date.`
          : `Your subscription ${d.number} is cancelled. There is no penalty.`,
      ],
      d.effective ? { url: d.url, label: "Manage my subscription" } : null,
      [],
    );
  }
  if (locale === "mg") {
    return build(
      `Fanajanonana ny famandrihana ${d.number}`,
      [
        `Salama ${d.name},`,
        d.effective
          ? `Voasoratra ny fangatahanao hijanona. Mijanona mavitrika ny famandrihana hatramin'ny ${d.effective}, ny faran'ny vanim-potoana efa voaloa ; tsy hisy faktiora hafa havoaka. Azonao foanana ny fangatahana alohan'io daty io.`
          : `Voajanona ny famandrihana ${d.number}. Tsy misy sazy.`,
      ],
      d.effective ? { url: d.url, label: "Hitantana ny famandrihana" } : null,
      [],
    );
  }
  return build(
    `Résiliation de l'abonnement ${d.number}`,
    [
      `Bonjour ${d.name},`,
      d.effective
        ? `Votre demande de résiliation est enregistrée. Votre abonnement reste actif jusqu'au ${d.effective}, fin de la période payée ; aucune nouvelle facture ne sera émise. Vous pouvez annuler la résiliation avant cette date.`
        : `Votre abonnement ${d.number} est résilié. Il n'y a aucune pénalité.`,
    ],
    d.effective ? { url: d.url, label: "Gérer mon abonnement" } : null,
    [],
  );
}

// ---------------------------------------------------------------------------
// Rapport livré
// ---------------------------------------------------------------------------

export function reportDeliveredMail(locale: Locale, d: { name: string; period: string; url: string }): Mail {
  if (locale === "en") {
    return build(`Your report for ${d.period} is available`, [`Hello ${d.name},`, `Your AFLEC Follow-up report for ${d.period} is available in your client area.`], { url: d.url, label: "Open my reports" }, []);
  }
  if (locale === "mg") {
    return build(`Azo alaina ny tatitrao ho an'ny ${d.period}`, [`Salama ${d.name},`, `Azo alaina ao amin'ny toeran'ny mpanjifa ny tatitra AFLEC Fanarahana ho an'ny ${d.period}.`], { url: d.url, label: "Hanokatra ny tatitra" }, []);
  }
  return build(`Votre rapport de ${d.period} est disponible`, [`Bonjour ${d.name},`, `Votre rapport AFLEC Suivi de ${d.period} est disponible dans votre espace client.`], { url: d.url, label: "Ouvrir mes rapports" }, []);
}
