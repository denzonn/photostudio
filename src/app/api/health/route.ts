import { NextResponse } from "next/server";
import { checkSystemHealth } from "@/lib/supabase/health";

/** GET /api/health: verifies DB, active event, and storage bucket (cached 30s). */
export async function GET() {
  const report = await checkSystemHealth();
  return NextResponse.json(report.body, {
    status: report.httpStatus,
    headers: { "Cache-Control": "no-store" },
  });
}
