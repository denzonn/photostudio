import { NextResponse, connection } from "next/server";
import { adminScope, getAdminSession, getKioskOwner, requireAdmin } from "@/lib/auth/session";
import { parseEventName, parseRetentionDays, parseTemplateId } from "@/lib/events/model";
import { createEvent, listAdminEvents, listKioskEvents } from "@/lib/events/store";
import { jsonError } from "@/lib/http/responses";
import { isTemplateVisible } from "@/lib/templates/store";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * GET /api/events: with an admin session, that admin's events (main admin: all) with gallery codes
 * and photo counts; with a kiosk session, the kiosk owner's events. `?for=kiosk` ignores the admin
 * session: a browser logged in to both must only offer events its kiosk may upload to.
 */
export async function GET(request: Request) {
  await connection();
  try {
    const forKiosk = new URL(request.url).searchParams.get("for") === "kiosk";
    const admin = forKiosk ? null : await getAdminSession(request);
    const kiosk = admin ? undefined : await getKioskOwner(request);
    if (!admin && !kiosk) return jsonError("Sesi berakhir. Masukkan PIN lagi.", 401, NO_STORE);
    const events = admin ? await listAdminEvents(adminScope(admin)) : await listKioskEvents(kiosk!);
    return NextResponse.json({ events }, { headers: NO_STORE });
  } catch (error) {
    console.error("Event list failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError("Daftar event tidak dapat dimuat.", 503, NO_STORE);
  }
}

/** POST /api/events (admin): JSON `{ name, templateId, retentionDays }`. */
export async function POST(request: Request) {
  const auth = await requireAdmin(request);
  if (auth.denied) return auth.denied;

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

  const scope = adminScope(auth.session);
  try {
    if (!(await isTemplateVisible(templateId, scope))) return jsonError("Template tidak ditemukan.", 400);
  } catch {
    return jsonError("API acara sedang tidak tersedia.", 503);
  }

  const result = await createEvent({ name, templateId, retentionDays }, scope);
  if (!result.ok) return jsonError(result.error, result.status);
  return NextResponse.json({ event: result.event }, { status: 201 });
}
