/**
 * Machine à états de l'abonnement « AFLEC Suivi » : table de transitions explicite, fonctions pures.
 * La base applique la même table (trigger subscriptions_guard) : une transition absente d'ici l'est aussi là-bas.
 *
 * Écart assumé avec la liste du Prompt 4 : un état initial `en_attente` (première facture émise, rien encaissé)
 * s'ajoute à `essai | active | impayee | suspendue | resiliee`. Sans lui, un abonnement jamais payé serait
 * indiscernable d'un abonnement en cours.
 */
export const SUBSCRIPTION_STATUSES = ["en_attente", "essai", "active", "impayee", "suspendue", "resiliee"] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const SUBSCRIPTION_EVENTS = [
  /** La facture de la période est entièrement payée. */
  "payment_confirmed",
  /** Facture échue depuis 7 jours sans paiement. */
  "overdue_7",
  /** Facture échue depuis 15 jours sans paiement. */
  "overdue_15",
  /** Résiliation demandée et la fin de période est atteinte. */
  "period_ended_cancelled",
  /** Résiliation demandée alors qu'aucune période payée ne court (jamais payé, impayé, suspendu). */
  "cancel_now",
  /** L'essai est terminé depuis plus de 7 jours sans paiement. */
  "trial_lapsed",
  /** La toute première facture est restée impayée 15 jours après son échéance. */
  "abandoned",
] as const;
export type SubscriptionEvent = (typeof SUBSCRIPTION_EVENTS)[number];

/** table[état][événement] = nouvel état. Une case absente est une transition illégale. */
export const TRANSITIONS: Readonly<Record<SubscriptionStatus, Readonly<Partial<Record<SubscriptionEvent, SubscriptionStatus>>>>> = {
  en_attente: { payment_confirmed: "active", abandoned: "resiliee", cancel_now: "resiliee" },
  essai: { payment_confirmed: "active", trial_lapsed: "resiliee", period_ended_cancelled: "resiliee" },
  active: { payment_confirmed: "active", overdue_7: "impayee", period_ended_cancelled: "resiliee" },
  impayee: { payment_confirmed: "active", overdue_15: "suspendue", cancel_now: "resiliee" },
  suspendue: { payment_confirmed: "active", cancel_now: "resiliee" },
  resiliee: {},
};

export class IllegalTransitionError extends Error {
  readonly code = "illegal_transition";
  constructor(
    readonly from: SubscriptionStatus,
    readonly event: SubscriptionEvent,
  ) {
    super(`Transition illégale : « ${event} » depuis « ${from} ».`);
    this.name = "IllegalTransitionError";
  }
}

export function canApply(from: SubscriptionStatus, event: SubscriptionEvent): boolean {
  return TRANSITIONS[from][event] !== undefined;
}

/** Nouvel état après `event`, ou IllegalTransitionError. Ne modifie rien. */
export function nextStatus(from: SubscriptionStatus, event: SubscriptionEvent): SubscriptionStatus {
  const to = TRANSITIONS[from][event];
  if (to === undefined) throw new IllegalTransitionError(from, event);
  return to;
}

/** Couples (de, vers) autorisés quand le statut CHANGE, tels que la base les impose. */
export const STATUS_CHANGES: ReadonlyArray<readonly [SubscriptionStatus, SubscriptionStatus]> = SUBSCRIPTION_STATUSES.flatMap(
  (from) =>
    [...new Set(Object.values(TRANSITIONS[from]))]
      .filter((to): to is SubscriptionStatus => to !== undefined && to !== from)
      .map((to) => [from, to] as const),
);

export function canChangeStatus(from: SubscriptionStatus, to: SubscriptionStatus): boolean {
  return from === to || STATUS_CHANGES.some(([f, t]) => f === from && t === to);
}

export function isSubscriptionStatus(v: unknown): v is SubscriptionStatus {
  return typeof v === "string" && (SUBSCRIPTION_STATUSES as readonly string[]).includes(v);
}

/** Les rapports sont gelés (non téléchargeables) tant que l'abonnement est suspendu. */
export function reportsAccessible(status: SubscriptionStatus): boolean {
  return status !== "suspendue";
}

/** Un abonnement qui peut encore être résilié, changé de formule ou réactivé. */
export function isLive(status: SubscriptionStatus): boolean {
  return status !== "resiliee";
}

/** Faut-il résilier tout de suite (aucune période payée à honorer) plutôt qu'à la fin de la période ? */
export function cancelsImmediately(status: SubscriptionStatus): boolean {
  return status === "en_attente" || status === "impayee" || status === "suspendue";
}
