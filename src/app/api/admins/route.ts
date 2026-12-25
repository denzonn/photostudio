import { NextResponse, connection } from "next/server";
import { insertAccount, listAccounts, MAX_ADMIN_NAME, NEW_PIN_PATTERN, parseAdminName } from "@/lib/auth/admins";
import {
  getAdminSession,
  isPinInUse,
  isThrottled,
  PIN_TAKEN_MESSAGE,
  recordPinFailure,
  requireSuperAdmin,
  THROTTLED_MESSAGE,
} from "@/lib/auth/session";
import { jsonError } from "@/lib/http/responses";

const NO_STORE = { "Cache-Control": "no-store" };

/** GET /api/admins (main admin): photobooth admin accounts. */
export async function GET(request: Request) {
  await connection();
  try {
    const session = await getAdminSession(request);
    if (!session) return jsonError("Sesi admin berakhir. Masukkan PIN lagi.", 401, NO_STORE);
    if (!session.isSuper) return jsonError("Hanya admin utama yang bisa melakukan ini.", 403, NO_STORE);
    return NextResponse.json({ admins: await listAccounts() }, { headers: NO_STORE });
  } catch (error) {
    console.error("Admin list failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError("Daftar admin tidak dapat dimuat.", 503, NO_STORE);
  }
}

/** POST /api/admins (main admin): JSON `{ name, pin }`. */
export async function POST(request: Request) {
  const auth = await requireSuperAdmin(request);
  if (auth.denied) return auth.denied;
  if (isThrottled(request, "admin")) return jsonError(THROTTLED_MESSAGE, 429);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
    if (typeof body !== "object" || body === null) throw new Error();
  } catch {
    return jsonError("Permintaan tidak valid.", 400);
  }
  const name = parseAdminName(body.name);
  if (!name) return jsonError(`Nama wajib diisi (maks. ${MAX_ADMIN_NAME} karakter).`, 400);
  if (typeof body.pin !== "string" || !NEW_PIN_PATTERN.test(body.pin)) {
    return jsonError("PIN harus 6–12 angka.", 400);
  }

  try {
    const taken = (await isPinInUse(body.pin, "admin")) || !(await insertAccount(name, body.pin)).ok;
    if (taken) {
      recordPinFailure(request, "admin");
      return jsonError(PIN_TAKEN_MESSAGE, 409);
    }
    return NextResponse.json({ admins: await listAccounts() }, { status: 201 });
  } catch (error) {
    console.error("Admin create failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError("Akun belum dapat disimpan.", 502);
  }
}
