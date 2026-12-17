import { NextResponse } from "next/server";
import { getPinConfig, hashPin, PIN_PATTERN, savePinSettings } from "@/lib/auth/pin-settings";
import { ADMIN_SESSION, isAdminRequest, requireAdmin, setSessionCookie, verifyPin } from "@/lib/auth/session";
import { jsonError } from "@/lib/http/responses";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * GET /api/admin/pins (admin): current PIN status, never the PINs or hashes themselves.
 * No same-origin check here: browsers omit `Origin` on same-origin GETs (the cookie is SameSite=strict).
 */
export async function GET(request: Request) {
  if (!(await isAdminRequest(request))) return jsonError("Sesi admin berakhir. Masukkan PIN lagi.", 401);
  const config = await getPinConfig();
  return NextResponse.json(
    {
      kioskAuthEnabled: config.kioskAuthEnabled,
      kioskPinSet: Boolean(config.kioskPinHash),
      adminPinSource: config.adminPinSource,
    },
    { headers: NO_STORE },
  );
}

/**
 * PUT /api/admin/pins (admin): JSON `{ kioskAuthEnabled?, kioskPin?, adminPin?, currentAdminPin? }`.
 * PINs are 4–12 digits. Changing the admin PIN needs the current one; the caller gets a new cookie.
 * Changing the kiosk PIN logs out every kiosk (their sessions are bound to the old PIN).
 */
export async function PUT(request: Request) {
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

  const config = await getPinConfig();
  const changes: { kiosk_auth_enabled?: string; kiosk_pin_hash?: string; admin_pin_hash?: string } = {};

  if ("kioskPin" in body && body.kioskPin !== "") {
    if (typeof body.kioskPin !== "string" || !PIN_PATTERN.test(body.kioskPin)) {
      return jsonError("PIN kiosk harus 4–12 angka.", 400);
    }
    changes.kiosk_pin_hash = hashPin(body.kioskPin);
  }

  if ("kioskAuthEnabled" in body) {
    if (typeof body.kioskAuthEnabled !== "boolean") return jsonError("Status PIN kiosk tidak valid.", 400);
    if (body.kioskAuthEnabled && !changes.kiosk_pin_hash && !config.kioskPinHash) {
      return jsonError("Isi PIN kiosk dulu sebelum mengaktifkannya.", 400);
    }
    changes.kiosk_auth_enabled = String(body.kioskAuthEnabled);
  }

  if ("adminPin" in body && body.adminPin !== "") {
    if (typeof body.adminPin !== "string" || !PIN_PATTERN.test(body.adminPin)) {
      return jsonError("PIN admin harus 4–12 angka.", 400);
    }
    if (typeof body.currentAdminPin !== "string" || !verifyPin(body.currentAdminPin, config.adminPinHash)) {
      return jsonError("PIN admin lama salah.", 400);
    }
    changes.admin_pin_hash = hashPin(body.adminPin);
  }

  if (Object.keys(changes).length === 0) return jsonError("Tidak ada perubahan.", 400);

  try {
    await savePinSettings(changes);
  } catch (error) {
    console.error("PIN settings save failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError("PIN belum dapat disimpan.", 502);
  }

  const updated = await getPinConfig();
  const response = NextResponse.json(
    {
      kioskAuthEnabled: updated.kioskAuthEnabled,
      kioskPinSet: Boolean(updated.kioskPinHash),
      adminPinSource: updated.adminPinSource,
    },
    { headers: NO_STORE },
  );
  // The admin's session is bound to the admin PIN: keep this browser logged in after changing it.
  if (changes.admin_pin_hash) setSessionCookie(response, ADMIN_SESSION, changes.admin_pin_hash);
  return response;
}
