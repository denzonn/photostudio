import { NextResponse } from "next/server";
import {
  ADMIN_SESSION,
  clearSessionCookie,
  getAdminSession,
  handlePinLogin,
  sessionUnavailable,
  type AdminSession,
} from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/http/same-origin";
import { jsonError } from "@/lib/http/responses";

const NO_STORE = { "Cache-Control": "no-store" };

/** GET: who is logged in to /master. POST { pin }: log in. DELETE: log out. */
export async function GET(request: Request) {
  let session: AdminSession | null;
  try {
    session = await getAdminSession(request);
  } catch (error) {
    return sessionUnavailable(error);
  }
  return NextResponse.json(
    session
      ? { authenticated: true, role: session.isSuper ? "super" : "admin", name: session.name }
      : { authenticated: false },
    { headers: NO_STORE },
  );
}

export async function POST(request: Request) {
  return handlePinLogin(request, ADMIN_SESSION);
}

export async function DELETE(request: Request) {
  if (!isSameOrigin(request)) return jsonError("Permintaan tidak diizinkan.", 403);
  const response = NextResponse.json({ authenticated: false }, { headers: NO_STORE });
  clearSessionCookie(response, ADMIN_SESSION);
  return response;
}
