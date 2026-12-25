import { NextResponse } from "next/server";
import { getActiveAccount, NEW_PIN_PATTERN, updateAccount } from "@/lib/auth/admins";
import { getPinConfig, hashPin, savePinSettings } from "@/lib/auth/pin-settings";
import {
  ADMIN_SESSION,
  getAdminSession,
  isPinInUse,
  isThrottled,
  PIN_TAKEN_MESSAGE,
  recordPinFailure,
  requireAdmin,
  setSessionCookie,
  THROTTLED_MESSAGE,
  verifyPin,
  type AdminSession,
} from "@/lib/auth/session";
import { jsonError } from "@/lib/http/responses";

const NO_STORE = { "Cache-Control": "no-store" };

async function status(session: AdminSession) {
  if (session.isSuper) {
    const config = await getPinConfig();
    return { role: "super", kioskPinSet: Boolean(config.kioskPinHash), adminPinSource: config.adminPinSource };
  }
  const account = await getActiveAccount(session.ownerId!);
  return { role: "admin", kioskPinSet: Boolean(account?.kiosk_pin_lookup) };
}

/**
 * GET /api/admin/pins (admin): PIN status of the logged-in admin, never PINs or hashes.
 * No same-origin check: browsers omit `Origin` on same-origin GETs (the cookie is SameSite=strict).
 */
export async function GET(request: Request) {
  try {
    const session = await getAdminSession(request);
    if (!session) return jsonError("Sesi admin berakhir. Masukkan PIN lagi.", 401);
    return NextResponse.json(await status(session), { headers: NO_STORE });
  } catch {
    return jsonError("Status PIN tidak dapat dimuat.", 503, NO_STORE);
  }
}

/**
 * PUT /api/admin/pins (admin): JSON `{ kioskPin?, adminPin?, currentAdminPin? }`, own PINs only.
 * `adminPin` is for the main admin (photobooth admins get theirs from the main admin).
 * New PINs are 6–12 digits and must not be anyone else's PIN; a "taken" answer counts as a failed
 * attempt. Changing a kiosk PIN logs out that owner's kiosks.
 */
export async function PUT(request: Request) {
  const auth = await requireAdmin(request);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (typeof parsed !== "object" || parsed === null) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonError("Permintaan tidak valid.", 400);
  }

  const kioskPin = body.kioskPin === "" ? undefined : body.kioskPin;
  const adminPin = body.adminPin === "" ? undefined : body.adminPin;
  if (kioskPin === undefined && adminPin === undefined) return jsonError("Tidak ada perubahan.", 400);
  if (kioskPin !== undefined && (typeof kioskPin !== "string" || !NEW_PIN_PATTERN.test(kioskPin))) {
    return jsonError("PIN kiosk harus 6–12 angka.", 400);
  }
  if (adminPin !== undefined) {
    if (!session.isSuper) return jsonError("PIN login diatur oleh admin utama.", 403);
    if (typeof adminPin !== "string" || !NEW_PIN_PATTERN.test(adminPin)) {
      return jsonError("PIN admin harus 6–12 angka.", 400);
    }
  }

  try {
    const config = await getPinConfig();
    if (isThrottled(request, "admin")) return jsonError(THROTTLED_MESSAGE, 429);
    if (adminPin !== undefined) {
      if (typeof body.currentAdminPin !== "string" || !verifyPin(body.currentAdminPin, config.adminPinHash)) {
        recordPinFailure(request, "admin");
        return jsonError("PIN admin lama salah.", 400);
      }
    }
    const exceptId = session.ownerId; // null = main admin
    const taken =
      (kioskPin !== undefined && (await isPinInUse(kioskPin as string, "kiosk", exceptId))) ||
      (adminPin !== undefined && (await isPinInUse(adminPin as string, "admin", exceptId)));
    if (isThrottled(request, "admin")) return jsonError(THROTTLED_MESSAGE, 429);
    if (taken) {
      recordPinFailure(request, "admin");
      return jsonError(PIN_TAKEN_MESSAGE, 409);
    }

    let newAdminHash: string | null = null;
    if (session.isSuper) {
      const changes: { kiosk_pin_hash?: string; admin_pin_hash?: string } = {};
      if (kioskPin !== undefined) changes.kiosk_pin_hash = hashPin(kioskPin as string);
      if (adminPin !== undefined) newAdminHash = changes.admin_pin_hash = hashPin(adminPin as string);
      await savePinSettings(changes);
    } else {
      const result = await updateAccount(session.ownerId!, { kioskPin: kioskPin as string });
      if (!result.ok && result.reason === "duplicate") {
        recordPinFailure(request, "admin");
        return jsonError(PIN_TAKEN_MESSAGE, 409);
      }
      if (!result.ok) return jsonError("Akun tidak ditemukan.", 404);
    }

    const response = NextResponse.json(await status(session), { headers: NO_STORE });
    // The session is bound to the admin PIN: keep this browser logged in after changing it.
    if (newAdminHash) setSessionCookie(response, ADMIN_SESSION, null, newAdminHash);
    return response;
  } catch (error) {
    console.error("PIN save failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError("PIN belum dapat disimpan.", 502);
  }
}
