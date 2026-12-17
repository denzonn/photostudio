import { NextResponse } from "next/server";
import { ADMIN_SESSION, handlePinLogin, isAdminRequest } from "@/lib/auth/session";

/** GET: is this browser logged in to /master? POST { pin }: log in (sets `admin_session`). */
export async function GET(request: Request) {
  return NextResponse.json(
    { authenticated: await isAdminRequest(request) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  return handlePinLogin(request, ADMIN_SESSION);
}
