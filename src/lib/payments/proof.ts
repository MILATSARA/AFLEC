/** Capture ou reçu joint à une déclaration de paiement : image ou PDF, 4 Mo au plus (limite des fonctions Vercel : 4,5 Mo), type vérifié sur le contenu. */
export const PROOF_MAX_BYTES = 4 * 1024 * 1024;

export interface ProofKind {
  ext: "jpg" | "png" | "webp" | "pdf";
  mime: "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
}

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);

/** Reconnaît le format par ses premiers octets : l'extension et le type MIME envoyés par le navigateur ne comptent pas. */
export function sniffProof(bytes: Uint8Array): ProofKind | null {
  if (bytes.length < 12) return null;
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { ext: "jpg", mime: "image/jpeg" };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { ext: "png", mime: "image/png" };
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return { ext: "webp", mime: "image/webp" };
  }
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { ext: "pdf", mime: "application/pdf" };
  return null;
}

export type ProofCheck = { ok: true; kind: ProofKind } | { ok: false; code: "proof_empty" | "proof_big" | "proof_type" };

export function checkProof(bytes: Uint8Array): ProofCheck {
  if (bytes.length === 0) return { ok: false, code: "proof_empty" };
  if (bytes.length > PROOF_MAX_BYTES) return { ok: false, code: "proof_big" };
  const kind = sniffProof(bytes);
  return kind ? { ok: true, kind } : { ok: false, code: "proof_type" };
}
