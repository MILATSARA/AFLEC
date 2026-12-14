/**
 * Type de vérification d'un lien de connexion Supabase. Un compte créé à la volée par generateLink reçoit un lien
 * de type « signup » ; un compte déjà confirmé reçoit « magiclink ». Vérifier avec le mauvais type échoue
 * (« lien expiré »), donc le type voyage avec le lien. Liste blanche : toute autre valeur retombe sur « magiclink ».
 */
export type OtpType = "magiclink" | "signup";

export function parseOtpType(value: unknown): OtpType {
  return value === "signup" ? "signup" : "magiclink";
}
