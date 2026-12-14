import { parseOtpType } from "@/lib/portal/otp";
import { NextResponse, type NextRequest } from "next/server";
import { createSessionClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  if (code) {
    const supabase = await createSessionClient();
    await supabase.auth.exchangeCodeForSession(code);
  } else if (tokenHash && /^[A-Za-z0-9_-]{16,200}$/.test(tokenHash)) {
    // Lien à jeton direct (tests de bout en bout, modèle d'e-mail personnalisé) : usage unique, vérifié par Supabase.
    const supabase = await createSessionClient();
    await supabase.auth.verifyOtp({ token_hash: tokenHash, type: parseOtpType(searchParams.get("type")) });
  }
  return NextResponse.redirect(`${origin}/admin`);
}
