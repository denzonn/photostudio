import { NextResponse } from "next/server";
import {
  KIOSK_COOKIE,
  KIOSK_SESSION_SECONDS,
  createKioskToken,
  isKioskAuthEnabled,
  isKioskRequest,
  verifyPin,
} from "@/lib/auth/kiosk";
import { jsonError } from "@/lib/http/responses";
import { isSameOrigin } from "@/lib/http/same-origin";

const MAX_FAILURES = 5;
const WINDOW_MS = 10 * 60 * 1000;
const NO_STORE = { "Cache-Control": "no-store" };

// Best-effort per-instance throttle; scrypt cost also slows brute force.
const failures = new Map<string, { count: number; resetAt: number }>();

function clientKey(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

function pruneExpiredFailures(now: number) {
  if (failures.size < 100) return;
  for (const [key, entry] of failures) {
    if (entry.resetAt <= now) failures.delete(key);
  }
}

export async function GET(request: Request) {
  return NextResponse.json({ authenticated: isKioskRequest(request) }, { headers: NO_STORE });
}

export async function POST(request: Request) {
  if (!isKioskAuthEnabled()) {
    return NextResponse.json({ authenticated: true }, { headers: NO_STORE });
  }

  if (!isSameOrigin(request)) {
    return jsonError("Permintaan tidak diizinkan.", 403);
  }

  const key = clientKey(request);
  const now = Date.now();
  pruneExpiredFailures(now);

  const record = failures.get(key);
  if (record && record.resetAt > now && record.count >= MAX_FAILURES) {
    return jsonError("Terlalu banyak percobaan. Coba lagi beberapa menit lagi.", 429);
  }

  let pin = "";
  try {
    const body: unknown = await request.json();
    if (typeof body === "object" && body !== null && "pin" in body && typeof body.pin === "string") {
      pin = body.pin;
    }
  } catch {
    return jsonError("Permintaan tidak valid.", 400);
  }

  if (!process.env.KIOSK_PIN_HASH || !process.env.SESSION_SECRET) {
    return jsonError("Kiosk belum dikonfigurasi.", 503);
  }

  if (!verifyPin(pin, process.env.KIOSK_PIN_HASH)) {
    const current = record && record.resetAt > now ? record : { count: 0, resetAt: now + WINDOW_MS };
    current.count += 1;
    failures.set(key, current);
    return jsonError("PIN salah.", 401);
  }

  failures.delete(key);
  const response = NextResponse.json({ authenticated: true }, { headers: NO_STORE });
  response.cookies.set(KIOSK_COOKIE, createKioskToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: KIOSK_SESSION_SECONDS,
  });
  return response;
}
