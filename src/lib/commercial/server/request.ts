import "server-only";
import { headers } from "next/headers";
import { hashIp } from "@/lib/rate-limit";

/** Empreinte de l'adresse IP de la requête en cours (jamais l'IP en clair). */
export async function requestIpHash(): Promise<string> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  return hashIp(ip, process.env.IP_HASH_SALT ?? "");
}
