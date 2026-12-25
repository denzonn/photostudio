import { NextResponse } from "next/server";
import { getKioskOwner, sessionUnavailable } from "@/lib/auth/session";
import { getEventId } from "@/lib/config/event";
import { UUID_PATTERN } from "@/lib/events/model";
import { jsonError } from "@/lib/http/responses";
import { isSameOrigin } from "@/lib/http/same-origin";
import { MAX_PHOTO_BYTES, PHOTO_SLUG_PATTERN } from "@/lib/photos/constants";
import { hasJpegSignature } from "@/lib/photos/identity";
import { storePhoto } from "@/lib/photos/upload";

export const maxDuration = 30;

/**
 * POST /api/photos: validates a collage upload and persists it via `storePhoto`.
 * Guards, in order: same-origin -> kiosk session -> size -> event config -> JPEG validation.
 */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError("Permintaan tidak diizinkan.", 403);

  let kiosk: Awaited<ReturnType<typeof getKioskOwner>>;
  try {
    kiosk = await getKioskOwner(request);
  } catch (error) {
    return sessionUnavailable(error);
  }
  if (!kiosk) {
    return jsonError("Sesi kiosk berakhir. Muat ulang halaman dan masukkan PIN.", 401);
  }

  const declaredLength = Number(request.headers.get("content-length"));
  // Collage + thumbnail (each <= MAX_PHOTO_BYTES) + multipart overhead.
  if (Number.isFinite(declaredLength) && declaredLength > 2 * MAX_PHOTO_BYTES + 65_536) {
    return jsonError("Ukuran kolase melebihi batas.", 413);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonError("Data kolase tidak dapat dibaca.", 400);
  }

  // The kiosk sends the event chosen in /setup; NEXT_PUBLIC_EVENT_ID is the fallback for old clients.
  const requestedEvent = formData.get("eventId");
  if (requestedEvent !== null && (typeof requestedEvent !== "string" || !UUID_PATTERN.test(requestedEvent))) {
    return jsonError("Event tidak valid. Pilih event lagi di setup.", 400);
  }
  const eventId = requestedEvent ?? getEventId();
  if (!eventId) return jsonError("Event belum dipilih. Pilih event di setup.", 400);

  const image = formData.get("image");
  if (!(image instanceof File) || image.type !== "image/jpeg") {
    return jsonError("Kolase harus berupa JPEG.", 400);
  }
  if (image.size === 0 || image.size > MAX_PHOTO_BYTES) {
    return jsonError("Ukuran kolase melebihi batas.", 413);
  }

  const bytes = Buffer.from(await image.arrayBuffer());
  if (!hasJpegSignature(bytes)) return jsonError("File kolase tidak valid.", 400);

  // Optional small preview for the event gallery.
  let thumb: Buffer | null = null;
  const thumbFile = formData.get("thumb");
  if (thumbFile instanceof File && thumbFile.size > 0) {
    if (thumbFile.type !== "image/jpeg" || thumbFile.size > MAX_PHOTO_BYTES) {
      return jsonError("Thumbnail tidak valid.", 400);
    }
    thumb = Buffer.from(await thumbFile.arrayBuffer());
    if (!hasJpegSignature(thumb)) return jsonError("Thumbnail tidak valid.", 400);
  }

  // Set when the guest retook a shot after the first version was already uploaded.
  const replaces = formData.get("replaces");
  if (replaces !== null && (typeof replaces !== "string" || !PHOTO_SLUG_PATTERN.test(replaces))) {
    return jsonError("Foto yang diganti tidak valid.", 400);
  }

  const result = await storePhoto(eventId, bytes, thumb, kiosk, replaces);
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
