import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/auth/cron";
import { jsonError } from "@/lib/http/responses";
import { runPhotoCleanup } from "@/lib/photos/cleanup";

export const maxDuration = 60;

/**
 * GET /api/cron/cleanup: scheduled daily by Vercel Cron (`vercel.json`).
 * Protected by `Authorization: Bearer <CRON_SECRET>`.
 */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return jsonError("Unauthorized", 401);
  }

  try {
    const summary = await runPhotoCleanup();
    return NextResponse.json(
      { status: "ok", ...summary },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Cleanup failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError("Cleanup gagal dijalankan.", 500);
  }
}
