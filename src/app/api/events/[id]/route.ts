import { NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/auth/session";
import { parseEventName, parseRetentionDays, parseTemplateId } from "@/lib/events/model";
import { updateEvent } from "@/lib/events/store";
import { jsonError } from "@/lib/http/responses";
import { isSameOrigin } from "@/lib/http/same-origin";

/** PATCH /api/events/[id] (admin): JSON `{ name?, templateId?, isActive?, retentionDays? }`. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return jsonError("Permintaan tidak diizinkan.", 403);
  if (!process.env.ADMIN_PIN_HASH) return jsonError("Master belum dikonfigurasi.", 503);
  if (!isAdminRequest(request)) return jsonError("Sesi admin berakhir. Masukkan PIN lagi.", 401);

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (typeof parsed !== "object" || parsed === null) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonError("Permintaan tidak valid.", 400);
  }

  const changes: { name?: string; templateId?: string; isActive?: boolean; retentionDays?: number } = {};
  if ("name" in body) {
    const name = parseEventName(body.name);
    if (!name) return jsonError("Nama event wajib diisi (maks. 120 karakter).", 400);
    changes.name = name;
  }
  if ("templateId" in body) {
    const templateId = parseTemplateId(body.templateId);
    if (!templateId) return jsonError("Template tidak valid.", 400);
    changes.templateId = templateId;
  }
  if ("isActive" in body) {
    if (typeof body.isActive !== "boolean") return jsonError("Status event tidak valid.", 400);
    changes.isActive = body.isActive;
  }
  if ("retentionDays" in body) {
    const retentionDays = parseRetentionDays(body.retentionDays);
    if (!retentionDays) return jsonError("Masa simpan foto harus 1–30 hari.", 400);
    changes.retentionDays = retentionDays;
  }
  if (Object.keys(changes).length === 0) return jsonError("Tidak ada perubahan.", 400);

  const result = await updateEvent((await context.params).id, changes);
  if (!result.ok) return jsonError(result.error, result.status);
  return NextResponse.json({ event: result.event });
}
