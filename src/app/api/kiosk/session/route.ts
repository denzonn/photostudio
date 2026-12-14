import { NextResponse } from "next/server";
import { KIOSK_SESSION, handlePinLogin, isKioskAuthEnabled, isKioskRequest } from "@/lib/auth/session";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  return NextResponse.json({ authenticated: isKioskRequest(request) }, { headers: NO_STORE });
}

export async function POST(request: Request) {
  if (!isKioskAuthEnabled()) {
    return NextResponse.json({ authenticated: true }, { headers: NO_STORE });
  }
  return handlePinLogin(request, KIOSK_SESSION);
}
