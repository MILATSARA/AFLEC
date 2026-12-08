import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/supabase/server";
import { toCsv } from "@/lib/csv";

export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return new NextResponse("Not found", { status: 404 });
  const { data } = await admin.supabase
    .from("leads")
    .select("created_at,full_name,organisation,email,phone,sector,service,status,locale,message")
    .order("created_at", { ascending: false });
  return new NextResponse(toCsv(data ?? []), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="demandes-aflec.csv"',
    },
  });
}
