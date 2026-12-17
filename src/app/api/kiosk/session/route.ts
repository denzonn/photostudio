import { NextResponse } from "next/server";
import { KIOSK_SESSION, handlePinLogin, isKioskRequest } from "@/lib/auth/session";

export async function GET(request: Request) {
  return NextResponse.json(
    { authenticated: await isKioskRequest(request) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** POST { pin }: kiosk login. When the kiosk PIN is off it simply answers `authenticated: true`. */
export async function POST(request: Request) {
  return handlePinLogin(request, KIOSK_SESSION);
}
