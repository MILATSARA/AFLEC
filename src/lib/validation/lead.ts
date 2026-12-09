import { z } from "zod";
import { leadServices, sectors } from "@/config/site";

/** Les messages sont des clés ; l'interface les traduit (contact.errors.*). */
export const leadSchema = z.object({
  fullName: z.string().trim().min(2, "fullName").max(120, "fullName"),
  organisation: z.string().trim().max(160).optional().default(""),
  email: z.string().trim().max(200).pipe(z.email("email")),
  phone: z.string().trim().max(40).optional().default(""),
  sector: z.enum(sectors),
  service: z.enum(leadServices),
  message: z.string().trim().min(20, "message").max(2000, "message"),
  consent: z.literal(true, { error: "consent" }),
  locale: z.enum(["fr", "en", "mg"]),
});

export type LeadInput = z.infer<typeof leadSchema>;

/** Convertit les erreurs zod en { champ: clé de message }. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "form");
    if (!out[field]) out[field] = issue.message;
  }
  return out;
}
