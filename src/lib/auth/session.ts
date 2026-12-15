import "server-only";

import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http/responses";
import { isSameOrigin } from "@/lib/http/same-origin";

/**
 * PIN sessions for the kiosk (`/setup`, `/capture`) and the admin (`/master`).
 * Both use an HMAC-signed `<expiresAt>.<signature>` cookie; the scope is part of the signed
 * message, so a kiosk cookie is never valid as an admin cookie.
 */
export interface SessionKind {
  scope: "kiosk" | "admin";
  cookie: string;
  pinHashEnv: "KIOSK_PIN_HASH" | "ADMIN_PIN_HASH";
  seconds: number;
}

export const KIOSK_SESSION: SessionKind = {
  scope: "kiosk",
  cookie: "kiosk_session",
  pinHashEnv: "KIOSK_PIN_HASH",
  seconds: 12 * 60 * 60,
};

export const ADMIN_SESSION: SessionKind = {
  scope: "admin",
  cookie: "admin_session",
  pinHashEnv: "ADMIN_PIN_HASH",
  seconds: 2 * 60 * 60,
};

/** Kiosk PIN gate is opt-in: set KIOSK_AUTH_ENABLED=true to require the kiosk PIN. Admin is always required. */
export function isKioskAuthEnabled() {
  return process.env.KIOSK_AUTH_ENABLED === "true";
}

/** Hash format: `<saltHex>:<scrypt(pin, salt, 32) hex>`; see scripts/hash-pin.mjs. */
export function verifyPin(pin: string, stored: string | undefined) {
  if (!stored || pin.length === 0 || pin.length > 64) return false;
  const [saltHex, keyHex] = stored.split(":");
  if (!saltHex || !keyHex) return false;

  try {
    const expected = Buffer.from(keyHex, "hex");
    const actual = scryptSync(pin, Buffer.from(saltHex, "hex"), expected.length);
    return expected.length > 0 && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function sign(scope: string, expiresAt: string, secret: string) {
  return createHmac("sha256", secret).update(`${scope}.${expiresAt}`).digest("hex");
}

function sessionSecret() {
  const secret = process.env.SESSION_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

export function createSessionToken(kind: SessionKind, now = Date.now()) {
  const secret = sessionSecret();
  if (!secret) throw new Error("SESSION_SECRET is not configured.");
  const expiresAt = String(Math.floor(now / 1000) + kind.seconds);
  return `${expiresAt}.${sign(kind.scope, expiresAt, secret)}`;
}

export function hasValidSession(request: Request, kind: SessionKind, now = Date.now()) {
  const secret = sessionSecret();
  if (!secret) return false;

  const cookieHeader = request.headers.get("cookie") ?? "";
  const match = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${kind.cookie}=`));
  const token = match?.slice(kind.cookie.length + 1);
  if (!token) return false;

  const [expiresAt, signature] = token.split(".");
  if (!expiresAt || !signature || !/^\d+$/.test(expiresAt) || !/^[0-9a-f]{64}$/i.test(signature)) {
    return false;
  }
  if (Number(expiresAt) * 1000 <= now) return false;

  const expected = Buffer.from(sign(kind.scope, expiresAt, secret), "hex");
  const actual = Buffer.from(signature, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function isKioskRequest(request: Request, now = Date.now()) {
  return !isKioskAuthEnabled() || hasValidSession(request, KIOSK_SESSION, now);
}

export function isAdminRequest(request: Request, now = Date.now()) {
  return Boolean(process.env.ADMIN_PIN_HASH) && hasValidSession(request, ADMIN_SESSION, now);
}

const MAX_FAILURES = 5;
const WINDOW_MS = 10 * 60 * 1000;
const NO_STORE = { "Cache-Control": "no-store" };

// Best-effort per-instance throttle (per scope + IP); scrypt cost also slows brute force.
const failures = new Map<string, { count: number; resetAt: number }>();

function pruneExpiredFailures(now: number) {
  if (failures.size < 100) return;
  for (const [key, entry] of failures) {
    if (entry.resetAt <= now) failures.delete(key);
  }
}

/** POST handler body shared by `/api/kiosk/session` and `/api/admin/session`. */
export async function handlePinLogin(request: Request, kind: SessionKind) {
  if (!isSameOrigin(request)) return jsonError("Permintaan tidak diizinkan.", 403);

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const key = `${kind.scope}:${ip}`;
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

  const pinHash = process.env[kind.pinHashEnv];
  const area = kind.scope === "admin" ? "Master" : "Kiosk";
  if (!pinHash) return jsonError(`${area} belum dikonfigurasi: ${kind.pinHashEnv} kosong.`, 503);
  if (!sessionSecret()) {
    return jsonError(`${area} belum dikonfigurasi: SESSION_SECRET kosong atau kurang dari 32 karakter.`, 503);
  }

  if (!verifyPin(pin, pinHash)) {
    const current = record && record.resetAt > now ? record : { count: 0, resetAt: now + WINDOW_MS };
    current.count += 1;
    failures.set(key, current);
    return jsonError("PIN salah.", 401);
  }

  failures.delete(key);
  const response = NextResponse.json({ authenticated: true }, { headers: NO_STORE });
  response.cookies.set(kind.cookie, createSessionToken(kind), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: kind.seconds,
  });
  return response;
}
