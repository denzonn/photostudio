import { NextResponse, connection } from "next/server";
import { isAdminRequest } from "@/lib/auth/session";
import { jsonError } from "@/lib/http/responses";
import { isSameOrigin } from "@/lib/http/same-origin";
import {
  MAX_FRAME_BYTES,
  MAX_FRAME_SIDE,
  MIN_FRAME_SIDE,
  parseName,
  parseSlots,
  readPngInfo,
} from "@/lib/templates/model";
import { createTemplate, listTemplates } from "@/lib/templates/store";

export const maxDuration = 30;

/** GET /api/templates: built-in + uploaded templates. Public: it only exposes frame artwork. */
export async function GET() {
  await connection();
  return NextResponse.json(
    { templates: await listTemplates() },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** POST /api/templates (admin): multipart `name`, `slots` (JSON), `frame` (PNG). */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError("Permintaan tidak diizinkan.", 403);
  if (!process.env.ADMIN_PIN_HASH) return jsonError("Master belum dikonfigurasi.", 503);
  if (!isAdminRequest(request)) return jsonError("Sesi admin berakhir. Masukkan PIN lagi.", 401);

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_FRAME_BYTES + 65_536) {
    return jsonError("Ukuran frame maksimal 5 MB.", 413);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonError("Data template tidak dapat dibaca.", 400);
  }

  const name = parseName(formData.get("name"));
  if (!name) return jsonError("Nama template wajib diisi (maks. 80 karakter).", 400);

  const slots = parseSlots(formData.get("slots"));
  if (!slots) return jsonError("Posisi foto tidak valid (1–6 slot).", 400);

  const frame = formData.get("frame");
  if (!(frame instanceof File) || frame.size === 0) return jsonError("Frame PNG wajib diunggah.", 400);
  if (frame.size > MAX_FRAME_BYTES) return jsonError("Ukuran frame maksimal 5 MB.", 413);

  const bytes = Buffer.from(await frame.arrayBuffer());
  const size = readPngInfo(bytes);
  if (!size) return jsonError("Frame harus berupa file PNG.", 400);
  if (!size.hasAlpha) {
    return jsonError("Frame belum punya area transparan. Kosongkan (transparan) bagian foto, lalu ekspor ulang sebagai PNG.", 400);
  }
  if (
    size.width < MIN_FRAME_SIDE ||
    size.height < MIN_FRAME_SIDE ||
    size.width > MAX_FRAME_SIDE ||
    size.height > MAX_FRAME_SIDE
  ) {
    return jsonError(`Ukuran frame harus ${MIN_FRAME_SIDE}–${MAX_FRAME_SIDE} px per sisi.`, 400);
  }

  const result = await createTemplate(name, slots, bytes, { width: size.width, height: size.height });
  if (!result.ok) return jsonError(result.error, result.status);
  return NextResponse.json({ template: result.template }, { status: 201 });
}
