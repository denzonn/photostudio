import { NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/auth/session";
import { jsonError } from "@/lib/http/responses";
import { isSameOrigin } from "@/lib/http/same-origin";
import { parseName, parseSlots, type TemplateSlot } from "@/lib/templates/model";
import { deleteTemplate, updateTemplate } from "@/lib/templates/store";

type Context = { params: Promise<{ id: string }> };

function guard(request: Request) {
  if (!isSameOrigin(request)) return jsonError("Permintaan tidak diizinkan.", 403);
  if (!process.env.ADMIN_PIN_HASH) return jsonError("Master belum dikonfigurasi.", 503);
  if (!isAdminRequest(request)) return jsonError("Sesi admin berakhir. Masukkan PIN lagi.", 401);
  return null;
}

/** PATCH /api/templates/[id] (admin): JSON `{ name?, slots? }`. */
export async function PATCH(request: Request, context: Context) {
  const denied = guard(request);
  if (denied) return denied;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (typeof parsed !== "object" || parsed === null) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonError("Permintaan tidak valid.", 400);
  }

  const changes: { name?: string; slots?: TemplateSlot[] } = {};
  if ("name" in body) {
    const name = parseName(body.name);
    if (!name) return jsonError("Nama template wajib diisi (maks. 80 karakter).", 400);
    changes.name = name;
  }
  if ("slots" in body) {
    const slots = parseSlots(body.slots);
    if (!slots) return jsonError("Posisi foto tidak valid (1–6 slot).", 400);
    changes.slots = slots;
  }
  if (!changes.name && !changes.slots) return jsonError("Tidak ada perubahan.", 400);

  const result = await updateTemplate((await context.params).id, changes);
  if (!result.ok) return jsonError(result.error, result.status);
  return NextResponse.json({ template: result.template });
}

/** DELETE /api/templates/[id] (admin). */
export async function DELETE(request: Request, context: Context) {
  const denied = guard(request);
  if (denied) return denied;

  const result = await deleteTemplate((await context.params).id);
  if (!result.ok) return jsonError(result.error, result.status);
  return new NextResponse(null, { status: 204 });
}
