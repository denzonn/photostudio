import { NextResponse } from "next/server";
import { adminScope, requireAdmin } from "@/lib/auth/session";
import { parseEventName, parseRetentionDays, parseTemplateId } from "@/lib/events/model";
import { eventUsesTemplate, updateEvent } from "@/lib/events/store";
import { jsonError } from "@/lib/http/responses";
import { isTemplateVisible } from "@/lib/templates/store";

/** PATCH /api/events/[id] (admin): JSON `{ name?, templateId?, isActive?, retentionDays? }`. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin(request);
  if (auth.denied) return auth.denied;
  const scope = adminScope(auth.session);
  const { id } = await context.params;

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
    try {
      // Keeping the current template is always fine: the main admin may have assigned one this admin cannot see.
      if (!(await isTemplateVisible(templateId, scope)) && !(await eventUsesTemplate(id, templateId, scope))) {
        return jsonError("Template tidak ditemukan.", 400);
      }
    } catch {
      return jsonError("API acara sedang tidak tersedia.", 503);
    }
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

  const result = await updateEvent(id, changes, scope);
  if (!result.ok) return jsonError(result.error, result.status);
  return NextResponse.json({ event: result.event });
}
