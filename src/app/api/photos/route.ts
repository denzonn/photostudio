import { NextResponse } from "next/server";
import { isKioskRequest } from "@/lib/auth/session";
import { getEventId } from "@/lib/config/event";
import { jsonError } from "@/lib/http/responses";
import { isSameOrigin } from "@/lib/http/same-origin";
import { MAX_PHOTO_BYTES } from "@/lib/photos/constants";
import { hasJpegSignature } from "@/lib/photos/identity";
import { storePhoto } from "@/lib/photos/upload";

export const maxDuration = 30;

/**
 * POST /api/photos: validates a collage upload and persists it via `storePhoto`.
 * Guards, in order: same-origin -> kiosk session -> size -> event config -> JPEG validation.
 */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError("Permintaan tidak diizinkan.", 403);

  if (!isKioskRequest(request)) {
    return jsonError("Sesi kiosk berakhir. Muat ulang halaman dan masukkan PIN.", 401);
  }

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_PHOTO_BYTES + 65_536) {
    return jsonError("Ukuran kolase melebihi batas.", 413);
  }

  const eventId = getEventId();
  if (!eventId) return jsonError("Konfigurasi acara belum tersedia.", 503);

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonError("Data kolase tidak dapat dibaca.", 400);
  }

  const image = formData.get("image");
  if (!(image instanceof File) || image.type !== "image/jpeg") {
    return jsonError("Kolase harus berupa JPEG.", 400);
  }
  if (image.size === 0 || image.size > MAX_PHOTO_BYTES) {
    return jsonError("Ukuran kolase melebihi batas.", 413);
  }

  const bytes = Buffer.from(await image.arrayBuffer());
  if (!hasJpegSignature(bytes)) return jsonError("File kolase tidak valid.", 400);

  const result = await storePhoto(eventId, bytes);
  if (!result.ok) {
    const headers = result.retryAfterSeconds
      ? { "Retry-After": String(result.retryAfterSeconds) }
      : undefined;
    return jsonError(result.error, result.status, headers);
  }

  return NextResponse.json(
    {
      status: "ready",
      downloadPath: `/api/photos/${result.slug}/download`,
      sharePath: `/api/photos/${result.slug}/share`,
      viewPath: `/p/${result.slug}`,
      expiresAt: result.expiresAt,
    },
    { status: 201 },
  );
}
