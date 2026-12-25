import { NextResponse } from "next/server";
import { KIOSK_SESSION, getKioskOwner, handlePinLogin, sessionUnavailable } from "@/lib/auth/session";

export async function GET(request: Request) {
  try {
    return NextResponse.json(
      { authenticated: Boolean(await getKioskOwner(request)) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return sessionUnavailable(error);
  }
}

/** POST { pin }: kiosk login. The PIN decides whose events this kiosk shows. */
export async function POST(request: Request) {
  return handlePinLogin(request, KIOSK_SESSION);
}
