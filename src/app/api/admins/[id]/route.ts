import { NextResponse } from "next/server";
import { ADMIN_UUID_PATTERN, listAccounts, NEW_PIN_PATTERN, parseAdminName, updateAccount } from "@/lib/auth/admins";
import {
  isPinInUse,
  isThrottled,
  PIN_TAKEN_MESSAGE,
  recordPinFailure,
  requireSuperAdmin,
  THROTTLED_MESSAGE,
} from "@/lib/auth/session";
import { jsonError } from "@/lib/http/responses";

/**
 * PATCH /api/admins/[id] (main admin): JSON `{ name?, pin?, isActive? }`. A new PIN or deactivation
 * logs that admin out at once (sessions are bound to the PIN and to `is_active`).
 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSuperAdmin(request);
  if (auth.denied) return auth.denied;
  const { id } = await context.params;
  if (!ADMIN_UUID_PATTERN.test(id)) return jsonError("Akun tidak ditemukan.", 404);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
    if (typeof body !== "object" || body === null) throw new Error();
  } catch {
    return jsonError("Permintaan tidak valid.", 400);
  }

  const changes: { name?: string; pin?: string; isActive?: boolean } = {};
  if ("name" in body) {
    const name = parseAdminName(body.name);
    if (!name) return jsonError("Nama tidak valid.", 400);
    changes.name = name;
  }
  if ("pin" in body && body.pin !== "") {
    if (typeof body.pin !== "string" || !NEW_PIN_PATTERN.test(body.pin)) {
      return jsonError("PIN harus 6–12 angka.", 400);
    }
    changes.pin = body.pin;
  }
  if ("isActive" in body) {
    if (typeof body.isActive !== "boolean") return jsonError("Status tidak valid.", 400);
    changes.isActive = body.isActive;
  }
  if (Object.keys(changes).length === 0) return jsonError("Tidak ada perubahan.", 400);

  try {
    if (changes.pin) {
      const taken = await isPinInUse(changes.pin, "admin", id);
      if (isThrottled(request, "admin")) return jsonError(THROTTLED_MESSAGE, 429);
      if (taken) {
        recordPinFailure(request, "admin");
        return jsonError(PIN_TAKEN_MESSAGE, 409);
      }
    }
    const result = await updateAccount(id, changes);
    if (!result.ok && result.reason === "duplicate") {
      recordPinFailure(request, "admin");
      return jsonError(PIN_TAKEN_MESSAGE, 409);
    }
    if (!result.ok) return jsonError("Akun tidak ditemukan.", 404);
    return NextResponse.json({ admins: await listAccounts() });
  } catch (error) {
    console.error("Admin update failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError("Akun belum dapat disimpan.", 502);
  }
}
