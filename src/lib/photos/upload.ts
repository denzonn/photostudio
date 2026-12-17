import "server-only";

import { withScope, type DataScope } from "@/lib/auth/scope";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { PHOTOS_BUCKET, THUMB_SUFFIX } from "./constants";
import { createPhotoSlug } from "./identity";
import { checkUploadQuota } from "./quota";

const DAY_MS = 24 * 60 * 60 * 1000;

export type StorePhotoResult =
  | {
      ok: true;
      slug: string;
      expiresAt: string;
    }
  | {
      ok: false;
      status: 409 | 429 | 502 | 503;
      error: string;
      retryAfterSeconds?: number;
    };

/**
 * Persists a validated JPEG collage for an active event:
 * checks event status -> checks upload quota -> uploads to Storage -> inserts metadata row
 * (with best-effort rollback of the uploaded object if metadata insert fails).
 */
export async function storePhoto(
  eventId: string,
  bytes: Buffer,
  thumb: Buffer | null,
  scope: DataScope,
): Promise<StorePhotoResult> {
  try {
    const supabase = createSupabaseAdminClient();

    // A kiosk may only upload to its owner's events.
    const { data: event, error: eventError } = await withScope(
      supabase.from("events").select("id,is_active,retention_days,max_photos").eq("id", eventId),
      scope,
    ).maybeSingle();

    if (eventError) {
      console.error("Photo upload event lookup failed:", eventError.message);
      return { ok: false, status: 503, error: "API acara sedang tidak tersedia." };
    }
    if (!event) {
      return { ok: false, status: 409, error: "Event tidak ditemukan. Pilih event lagi di setup." };
    }
    if (!event.is_active) {
      return { ok: false, status: 409, error: "Event sudah ditutup. Pilih event lain di setup." };
    }

    const quota = await checkUploadQuota(supabase, event.id, event.max_photos);
    if (!quota.ok) {
      if (quota.reason === "rate") {
        return {
          ok: false,
          status: 429,
          error: "Terlalu banyak unggahan. Coba lagi sebentar.",
          retryAfterSeconds: 30,
        };
      }
      if (quota.reason === "full") {
        return { ok: false, status: 409, error: "Kuota foto acara sudah penuh." };
      }
      return { ok: false, status: 503, error: "API acara sedang tidak tersedia." };
    }

    const slug = createPhotoSlug();
    const storagePath = `${event.id}/${slug}.jpg`;
    const { error: uploadError } = await supabase.storage
      .from(PHOTOS_BUCKET)
      .upload(storagePath, bytes, {
        contentType: "image/jpeg",
        cacheControl: "60",
        upsert: false,
      });

    if (uploadError) {
      console.error("Photo upload to storage failed:", uploadError.message);
      return { ok: false, status: 502, error: "Kolase belum dapat disimpan online." };
    }

    // Thumbnail is best effort: the gallery falls back to the full collage without it.
    let thumbPath: string | null = null;
    if (thumb) {
      const path = `${event.id}/${slug}${THUMB_SUFFIX}`;
      const { error: thumbError } = await supabase.storage
        .from(PHOTOS_BUCKET)
        .upload(path, thumb, { contentType: "image/jpeg", cacheControl: "3600", upsert: false });
      if (thumbError) console.error("Thumbnail upload failed:", thumbError.message);
      else thumbPath = path;
    }

    const completedAt = new Date();
    const expiresAt = new Date(completedAt.getTime() + event.retention_days * DAY_MS);
    const { error: insertError } = await supabase.from("photos").insert({
      event_id: event.id,
      slug,
      storage_path: storagePath,
      thumb_path: thumbPath,
      status: "ready",
      size_bytes: bytes.byteLength,
      thumb_size_bytes: thumbPath && thumb ? thumb.byteLength : null,
      created_at: completedAt.toISOString(),
      completed_at: completedAt.toISOString(),
      expires_at: expiresAt.toISOString(),
    });

    if (insertError) {
      console.error("Photo metadata insert failed:", insertError.message);
      // Roll back the object; the daily cleanup job also removes any orphan this misses.
      const { error: cleanupError } = await supabase.storage
        .from(PHOTOS_BUCKET)
        .remove(thumbPath ? [storagePath, thumbPath] : [storagePath]);
      if (cleanupError) console.error("Orphaned photo cleanup failed:", cleanupError.message);
      return { ok: false, status: 502, error: "Kolase belum dapat disimpan online." };
    }

    return { ok: true, slug, expiresAt: expiresAt.toISOString() };
  } catch (error) {
    console.error("Photo upload failed:", error instanceof Error ? error.message : "Unknown error");
    return { ok: false, status: 503, error: "API foto sedang tidak tersedia." };
  }
}
