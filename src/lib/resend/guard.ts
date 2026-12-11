/**
 * Adresses réservées (RFC 2606 / RFC 6761) : elles ne peuvent jamais être livrées. Aucun e-mail ne leur est
 * envoyé, ce qui évite des rebonds qui abîmeraient la réputation de l'expéditeur et permet de tester
 * les parcours complets sans courrier réel.
 */
const RESERVED_TLDS = new Set(["test", "invalid", "example", "localhost"]);
const RESERVED_DOMAINS = new Set(["example.com", "example.org", "example.net"]);

export function isReservedAddress(email: string): boolean {
  const at = email.lastIndexOf("@");
  if (at < 0) return false;
  const domain = email.slice(at + 1).trim().toLowerCase();
  if (!domain) return false;
  if (RESERVED_DOMAINS.has(domain)) return true;
  const labels = domain.split(".");
  return RESERVED_TLDS.has(labels[labels.length - 1]) || RESERVED_DOMAINS.has(labels.slice(-2).join("."));
}
