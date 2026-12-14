import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { MAX_UPLOADS_PER_MINUTE } from "./constants";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

export type QuotaResult = { ok: true } | { ok: false; reason: "rate" | "full" | "error" };

/**
 * Upload guard: per-minute rate limit and the event's `max_photos` cap.
 * Both are counted in Postgres so they hold across serverless instances.
 */
export async function checkUploadQuota(
  supabase: AdminClient,
  eventId: string,
  maxPhotos: number,
): Promise<QuotaResult> {
  const [total, recent] = await Promise.all([
    supabase
      .from("photos")
      .select("id", { count: "exact", head: true })
      .eq("event_id", eventId)
      .eq("status", "ready"),
    supabase
      .from("photos")
      .select("id", { count: "exact", head: true })
      .eq("event_id", eventId)
      .gte("created_at", new Date(Date.now() - 60_000).toISOString()),
  ]);

  if (total.error || recent.error) {
    console.error("Photo quota lookup failed:", (total.error ?? recent.error)?.message);
    return { ok: false, reason: "error" };
  }
  if ((recent.count ?? 0) >= MAX_UPLOADS_PER_MINUTE) return { ok: false, reason: "rate" };
  if ((total.count ?? 0) >= maxPhotos) return { ok: false, reason: "full" };
  return { ok: true };
}
