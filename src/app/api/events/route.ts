import { NextResponse, connection } from "next/server";
import { isAdminRequest, requireAdmin } from "@/lib/auth/session";
import { parseEventName, parseRetentionDays, parseTemplateId } from "@/lib/events/model";
import { createEvent, listAdminEvents, listKioskEvents } from "@/lib/events/store";
import { jsonError } from "@/lib/http/responses";

const NO_STORE = { "Cache-Control": "no-store" };

/** GET /api/events: events for the kiosk; with an admin session also gallery codes + photo counts. */
export async function GET(request: Request) {
  await connection();
  try {
    const events = (await isAdminRequest(request)) ? await listAdminEvents() : await listKioskEvents();
    return NextResponse.json({ events }, { headers: NO_STORE });
  } catch (error) {
    console.error("Event list failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError("Daftar event tidak dapat dimuat.", 503, NO_STORE);
  }
}

/** POST /api/events (admin): JSON `{ name, templateId, retentionDays }`. */
export async function POST(request: Request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (typeof parsed !== "object" || parsed === null) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonError("Permintaan tidak valid.", 400);
  }

  const name = parseEventName(body.name);
  if (!name) return jsonError("Nama event wajib diisi (maks. 120 karakter).", 400);
  const templateId = parseTemplateId(body.templateId);
  if (!templateId) return jsonError("Template tidak valid.", 400);
  const retentionDays = parseRetentionDays(body.retentionDays ?? 7);
  if (!retentionDays) return jsonError("Masa simpan foto harus 1–30 hari.", 400);

  const result = await createEvent({ name, templateId, retentionDays });
  if (!result.ok) return jsonError(result.error, result.status);
  return NextResponse.json({ event: result.event }, { status: 201 });
}
