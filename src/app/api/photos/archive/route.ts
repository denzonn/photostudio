import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http/responses";
import { isLocalSameOrigin } from "@/lib/http/same-origin";
import { hasJpegSignature } from "@/lib/photos/identity";

const MAX_ARCHIVE_BYTES = 15 * 1_048_576;

function formatLocalSaveTime(date: Date) {
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
  return `${time}-${String(date.getMilliseconds()).padStart(3, "0")}`;
}

/**
 * POST /api/photos/archive: saves a high-quality copy to `archive_photo/` on the local machine.
 * Localhost only (needs a writable disk); disabled on Vercel by the same-origin check + read-only FS.
 */
export async function POST(request: Request) {
  if (!isLocalSameOrigin(request)) {
    return jsonError("Permintaan lokal tidak diizinkan.", 403);
  }

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_ARCHIVE_BYTES + 65_536) {
    return jsonError("Ukuran kolase melebihi batas arsip lokal.", 413);
  }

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

  if (image.size === 0 || image.size > MAX_ARCHIVE_BYTES) {
    return jsonError("Ukuran kolase melebihi batas arsip lokal.", 413);
  }

  let bytes: Buffer;
  try {
    bytes = Buffer.from(await image.arrayBuffer());
  } catch {
    return jsonError("File kolase tidak dapat dibaca.", 400);
  }

  if (!hasJpegSignature(bytes)) {
    return jsonError("File kolase tidak valid.", 400);
  }

  const savedAt = new Date();
  const fileName = `photobooth-ppgt-natal-2026-${formatLocalSaveTime(savedAt)}-${randomUUID()}.jpg`;
  const archiveDirectory = join(process.cwd(), "archive_photo");

  try {
    await mkdir(archiveDirectory, { recursive: true });
    await writeFile(join(archiveDirectory, fileName), bytes, { flag: "wx" });
  } catch (error) {
    console.error(
      "Local photo archive write failed:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return jsonError("Kolase tidak dapat disimpan ke archive_photo.", 500);
  }

  return NextResponse.json({ status: "saved", fileName }, { status: 201 });
}
