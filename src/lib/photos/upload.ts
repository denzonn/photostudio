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
 * checks event -> already stored? -> event status -> upload quota -> uploads to Storage -> inserts
 * metadata row. Safe to retry: the slug and paths depend only on the event and the image. If the
 * insert fails the object stays for the retry to reuse; the daily cleanup removes it otherwise.
 * `replaces`: slug of the version this collage retakes; it is hidden from the gallery, not removed.
 */
export async function storePhoto(
  eventId: string,
  bytes: Buffer,
  thumb: Buffer | null,
  scope: DataScope,
  replaces: string | null = null,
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

    const slug = createPhotoSlug(event.id, bytes);
    const findStored = () =>
      supabase.from("photos").select("expires_at").eq("slug", slug).maybeSingle();

    const hideReplaced = async () => {
      if (!replaces || replaces === slug) return;
      const { error } = await supabase
        .from("photos")
        .update({ status: "deleted" })
        .eq("event_id", event.id)
        .eq("slug", replaces);
      if (error) console.error("Hiding the replaced photo failed:", error.message);
    };

    // Before the status/quota checks: a photo that is already saved must not answer "closed" or "full".
    const { data: stored, error: storedError } = await findStored();
    if (storedError) {
      console.error("Photo upload lookup failed:", storedError.message);
      return { ok: false, status: 503, error: "API foto sedang tidak tersedia." };
    }
    if (stored) {
      await hideReplaced();
      return { ok: true, slug, expiresAt: stored.expires_at };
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

    const storagePath = `${event.id}/${slug}.jpg`;
    const { error: uploadError } = await supabase.storage
      .from(PHOTOS_BUCKET)
      .upload(storagePath, bytes, {
        contentType: "image/jpeg",
        cacheControl: "60",
        upsert: true, // a failed earlier attempt may have left the same file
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
        .upload(path, thumb, { contentType: "image/jpeg", cacheControl: "3600", upsert: true });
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
      // The row may exist anyway: a parallel attempt won, or only the DB response was lost.
      const { data: saved } = await findStored();
      if (saved) {
        await hideReplaced();
        return { ok: true, slug, expiresAt: saved.expires_at };
      }
      console.error("Photo metadata insert failed:", insertError.message);
      return { ok: false, status: 502, error: "Kolase belum dapat disimpan online." };
    }

    await hideReplaced();
    return { ok: true, slug, expiresAt: expiresAt.toISOString() };
  } catch (error) {
    console.error("Photo upload failed:", error instanceof Error ? error.message : "Unknown error");
    return { ok: false, status: 503, error: "API foto sedang tidak tersedia." };
  }
}
