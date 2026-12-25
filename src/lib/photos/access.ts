import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  DOWNLOAD_FILE_NAME,
  PHOTOS_BUCKET,
  PHOTO_SLUG_PATTERN,
} from "./constants";

export type PhotoAccess =
  | { status: "ok"; url: string }
  | { status: "invalid" | "not_found" | "expired" | "unavailable" };

type AccessFailure = Exclude<PhotoAccess["status"], "ok">;

export const ACCESS_HTTP_STATUS: Record<AccessFailure, number> = {
  invalid: 404,
  not_found: 404,
  expired: 410,
  unavailable: 503,
};

export const ACCESS_MESSAGES: Record<AccessFailure, string> = {
  invalid: "Foto tidak ditemukan.",
  not_found: "Foto tidak ditemukan.",
  expired: "Masa unduh foto telah berakhir.",
  unavailable: "Foto sedang tidak tersedia. Coba lagi nanti.",
};

interface AccessOptions {
  /** Signed URL lifetime. */
  seconds: number;
  /** When set, the signed URL forces a download with this file name. */
  forceDownload?: boolean;
}

/**
 * Single place that decides whether a slug may be viewed/downloaded and
 * mints a short-lived signed URL for the private storage object.
 * Used by `/p/[slug]`, `/api/photos/[slug]/share` and `/api/photos/[slug]/download`.
 */
export async function getPhotoAccess(slug: string, options: AccessOptions): Promise<PhotoAccess> {
  if (!PHOTO_SLUG_PATTERN.test(slug)) return { status: "invalid" };

  try {
    const supabase = createSupabaseAdminClient();
    const { data: photo, error } = await supabase
      .from("photos")
      .select("storage_path,status,expires_at")
      .eq("slug", slug)
      .maybeSingle();

    if (error) {
      console.error("Photo lookup failed:", error.message);
      return { status: "unavailable" };
    }
    if (!photo) return { status: "not_found" };
    // "deleted" = replaced by a retake: hidden from the gallery, but an already scanned QR keeps working.
    if (!["ready", "deleted"].includes(photo.status) || Date.parse(photo.expires_at) <= Date.now()) {
      return { status: "expired" };
    }

    const { data: signed, error: signedError } = await supabase.storage
      .from(PHOTOS_BUCKET)
      .createSignedUrl(
        photo.storage_path,
        options.seconds,
        options.forceDownload ? { download: DOWNLOAD_FILE_NAME } : undefined,
      );

    if (signedError || !signed) {
      console.error("Signed URL creation failed:", signedError?.message);
      return { status: "unavailable" };
    }

    return { status: "ok", url: signed.signedUrl };
  } catch (error) {
    console.error("Photo access failed:", error instanceof Error ? error.message : "Unknown error");
    return { status: "unavailable" };
  }
}
