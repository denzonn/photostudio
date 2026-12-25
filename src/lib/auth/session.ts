import "server-only";

import { createHash, createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http/responses";
import { isSameOrigin } from "@/lib/http/same-origin";
import { findAccountByPin, getActiveAccount, isAccountPinTaken, type PinScope } from "./admins";
import { getPinConfig } from "./pin-settings";
import type { DataScope } from "./scope";

/**
 * PIN sessions for the admin (`/master`) and the kiosk (`/setup`, `/capture`).
 *
 * Cookie value: `<owner>.<expiresAt>.<signature>`, owner = `super` (main admin) or a photobooth
 * admin's UUID. The HMAC covers scope + owner + a fingerprint of that owner's current PIN hash, so a
 * kiosk cookie is never an admin cookie, and changing a PIN or deactivating an account ends the
 * old sessions at once.
 */
export interface SessionKind {
  scope: "kiosk" | "admin";
  cookie: string;
  seconds: number;
}

export const KIOSK_SESSION: SessionKind = { scope: "kiosk", cookie: "kiosk_session", seconds: 12 * 60 * 60 };
export const ADMIN_SESSION: SessionKind = { scope: "admin", cookie: "admin_session", seconds: 2 * 60 * 60 };

const NO_STORE = { "Cache-Control": "no-store" };
const SUPER = "super";
const OWNER_PATTERN = /^(super|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** Who is logged in to /master. Main admin: ownerId null, sees everything. */
export interface AdminSession {
  isSuper: boolean;
  ownerId: string | null;
  name: string;
}

/** Data an admin session may touch. */
export const adminScope = (session: AdminSession): DataScope =>
  session.isSuper ? { all: true } : { ownerId: session.ownerId };

/** Hash format: `<saltHex>:<scrypt(pin, salt, 32) hex>`; see scripts/hash-pin.mjs. */
export function verifyPin(pin: string, stored: string | null | undefined) {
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

function sessionSecret() {
  const secret = process.env.SESSION_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

function sign(kind: SessionKind, owner: string, pinHash: string, expiresAt: string, secret: string) {
  const fingerprint = createHash("sha256").update(pinHash).digest("hex").slice(0, 16);
  return createHmac("sha256", secret).update(`${kind.scope}.${owner}.${fingerprint}.${expiresAt}`).digest("hex");
}

function readToken(request: Request, kind: SessionKind) {
  const cookieHeader = request.headers.get("cookie") ?? "";
  const match = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${kind.cookie}=`));
  const [owner, expiresAt, signature] = (match?.slice(kind.cookie.length + 1) ?? "").split(".");
  if (!owner || !OWNER_PATTERN.test(owner) || !expiresAt || !/^\d+$/.test(expiresAt)) return null;
  if (!signature || !/^[0-9a-f]{64}$/i.test(signature) || Number(expiresAt) * 1000 <= Date.now()) return null;
  return { owner: owner.toLowerCase(), expiresAt, signature };
}

/** The owner's current PIN hash for this scope (null = cannot be logged in), plus their name. */
async function ownerPin(kind: SessionKind, owner: string): Promise<{ pinHash: string; name: string } | null> {
  if (owner === SUPER) {
    const config = await getPinConfig();
    const pinHash = kind.scope === "admin" ? config.adminPinHash : config.kioskPinHash;
    return pinHash ? { pinHash, name: "Admin utama" } : null;
  }
  const account = await getActiveAccount(owner);
  const pinHash = kind.scope === "admin" ? account?.pin_lookup : account?.kiosk_pin_lookup;
  return account && pinHash ? { pinHash, name: account.name } : null;
}

/**
 * Verified owner of the request's session cookie, or null. Throws when the owner cannot be looked up
 * (DB down): that is a retryable 5xx, not an ended session.
 */
async function sessionOwner(request: Request, kind: SessionKind) {
  const secret = sessionSecret();
  const token = readToken(request, kind);
  if (!secret || !token) return null;

  const pin = await ownerPin(kind, token.owner);
  if (!pin) return null;

  const expected = Buffer.from(sign(kind, token.owner, pin.pinHash, token.expiresAt, secret), "hex");
  const actual = Buffer.from(token.signature, "hex");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return { owner: token.owner, name: pin.name };
}

export async function getAdminSession(request: Request): Promise<AdminSession | null> {
  const owner = await sessionOwner(request, ADMIN_SESSION);
  if (!owner) return null;
  const isSuper = owner.owner === SUPER;
  return { isSuper, ownerId: isSuper ? null : owner.owner, name: owner.name };
}

/** The kiosk's owner (`null` = main admin), or undefined when the kiosk is not logged in. */
export async function getKioskOwner(request: Request): Promise<{ ownerId: string | null } | undefined> {
  const owner = await sessionOwner(request, KIOSK_SESSION);
  if (!owner) return undefined;
  return { ownerId: owner.owner === SUPER ? null : owner.owner };
}

/** 503 for a session that could not be checked. */
export function sessionUnavailable(error: unknown) {
  console.error("Session owner lookup failed:", error instanceof Error ? error.message : "Unknown error");
  return jsonError("Sesi tidak dapat diperiksa. Coba lagi.", 503, NO_STORE);
}

/** Guard for admin mutations: same-origin + valid admin session. */
export async function requireAdmin(
  request: Request,
): Promise<{ session: AdminSession; denied?: undefined } | { denied: Response; session?: undefined }> {
  if (!isSameOrigin(request)) return { denied: jsonError("Permintaan tidak diizinkan.", 403) };
  let session: AdminSession | null;
  try {
    session = await getAdminSession(request);
  } catch (error) {
    return { denied: sessionUnavailable(error) };
  }
  if (!session) return { denied: jsonError("Sesi admin berakhir. Masukkan PIN lagi.", 401) };
  return { session };
}

/** Same as requireAdmin, but only for the main admin. */
export async function requireSuperAdmin(request: Request) {
  const auth = await requireAdmin(request);
  if (auth.denied) return auth;
  if (!auth.session.isSuper) return { denied: jsonError("Hanya admin utama yang bisa melakukan ini.", 403) };
  return auth;
}

const COOKIE_BASE = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/",
};

/** Puts a fresh session cookie on `response` (login, or after changing one's own PIN). */
export function setSessionCookie(response: NextResponse, kind: SessionKind, ownerId: string | null, pinHash: string) {
  const secret = sessionSecret();
  if (!secret) throw new Error("SESSION_SECRET is not configured.");
  const owner = ownerId ?? SUPER;
  const expiresAt = String(Math.floor(Date.now() / 1000) + kind.seconds);
  response.cookies.set(kind.cookie, `${owner}.${expiresAt}.${sign(kind, owner, pinHash, expiresAt, secret)}`, {
    ...COOKIE_BASE,
    maxAge: kind.seconds,
  });
}

export function clearSessionCookie(response: NextResponse, kind: SessionKind) {
  response.cookies.set(kind.cookie, "", { ...COOKIE_BASE, maxAge: 0 });
}

// ---- Brute-force throttle ------------------------------------------------------------------

const MAX_FAILURES = 5;
const MAX_VISITOR_FAILURES = 50;
const MAX_PEER_FAILURES = 300;
const WINDOW_MS = 10 * 60 * 1000;

// Best-effort per-instance throttle (per scope + IP); scrypt cost also slows brute force.
const failures = new Map<string, { count: number; resetAt: number }>();

/**
 * `client` is the whole X-Forwarded-For chain; a caller can vary it by sending the header itself.
 * `visitor` is the hop before the last: the real visitor when a CDN (Hostinger's hcdn) is in front.
 * `peer` is the last hop, which cannot be forged. It may be a CDN address shared by many visitors,
 * hence the high limit. Only `client` is reset by a successful login.
 */
function throttleKeys(request: Request, scope: string) {
  const chain = request.headers.get("x-forwarded-for")?.trim() || "unknown";
  const hops = chain.split(",").map((hop) => hop.trim());
  return {
    client: `${scope}:client:${chain}`,
    ...(hops.length > 1 ? { visitor: `${scope}:visitor:${hops.at(-2)}` } : {}),
    peer: `${scope}:peer:${hops.at(-1)}`,
  };
}

/**
 * True when this IP already failed too often in this scope. Check it again after the PIN lookup,
 * before answering: parallel requests all pass a check made only at the start.
 */
export function isThrottled(request: Request, scope: SessionKind["scope"]) {
  const now = Date.now();
  if (failures.size >= 100) {
    for (const [key, entry] of failures) if (entry.resetAt <= now) failures.delete(key);
  }
  const reached = (key: string, max: number) => {
    const record = failures.get(key);
    return Boolean(record && record.resetAt > now && record.count >= max);
  };
  const { client, visitor, peer } = throttleKeys(request, scope);
  return (
    reached(client, MAX_FAILURES) ||
    (visitor !== undefined && reached(visitor, MAX_VISITOR_FAILURES)) ||
    reached(peer, MAX_PEER_FAILURES)
  );
}

/**
 * Counts a failure: a wrong PIN at login, and also a rejected "PIN already used" when setting a PIN
 * (otherwise that message would be a faster way to guess someone else's PIN than the login screen).
 */
export function recordPinFailure(request: Request, scope: SessionKind["scope"]) {
  const now = Date.now();
  for (const key of Object.values(throttleKeys(request, scope))) {
    const record = failures.get(key);
    const current = record && record.resetAt > now ? record : { count: 0, resetAt: now + WINDOW_MS };
    current.count += 1;
    failures.set(key, current);
  }
}

/**
 * True when someone else already logs in with this PIN in this scope (the main admin or another
 * account). Callers count a "taken" answer as a throttle failure.
 */
export async function isPinInUse(pin: string, scope: PinScope, exceptAccountId?: string | null) {
  const config = await getPinConfig();
  const superHash = scope === "admin" ? config.adminPinHash : config.kioskPinHash;
  // exceptAccountId === null: the main admin is changing their own PIN.
  if (exceptAccountId !== null && verifyPin(pin, superHash)) return true;
  return isAccountPinTaken(pin, scope, exceptAccountId ?? undefined);
}

export const PIN_TAKEN_MESSAGE = "PIN ini sudah dipakai. Pilih PIN lain.";

export const THROTTLED_MESSAGE = "Terlalu banyak percobaan. Coba lagi beberapa menit lagi.";

/** POST handler body shared by `/api/kiosk/session` and `/api/admin/session`: the PIN decides the owner. */
export async function handlePinLogin(request: Request, kind: SessionKind) {
  if (!isSameOrigin(request)) return jsonError("Permintaan tidak diizinkan.", 403);
  if (isThrottled(request, kind.scope)) return jsonError(THROTTLED_MESSAGE, 429);

  let pin = "";
  try {
    const body: unknown = await request.json();
    if (typeof body === "object" && body !== null && "pin" in body && typeof body.pin === "string") {
      pin = body.pin;
    }
  } catch {
    return jsonError("Permintaan tidak valid.", 400);
  }

  const area = kind.scope === "admin" ? "Master" : "Kiosk";
  if (!sessionSecret()) {
    return jsonError(`${area} belum dikonfigurasi: SESSION_SECRET kosong atau kurang dari 32 karakter.`, 503);
  }
  let config: Awaited<ReturnType<typeof getPinConfig>>;
  try {
    config = await getPinConfig();
  } catch {
    return jsonError(`${area} sedang tidak tersedia. Coba lagi.`, 503);
  }
  if (kind.scope === "admin" && !config.adminPinHash) {
    return jsonError("Master belum dikonfigurasi: ADMIN_PIN_HASH kosong.", 503);
  }

  // Main admin first, then photobooth admin accounts.
  let owner: { ownerId: string | null; pinHash: string } | null = null;
  const superHash = kind.scope === "admin" ? config.adminPinHash : config.kioskPinHash;
  if (verifyPin(pin, superHash)) {
    owner = { ownerId: null, pinHash: superHash! };
  } else if (/^\d{4,12}$/.test(pin)) {
    try {
      const account = await findAccountByPin(pin, kind.scope);
      const pinHash = kind.scope === "admin" ? account?.pin_lookup : account?.kiosk_pin_lookup;
      if (account && pinHash) owner = { ownerId: account.id, pinHash };
    } catch (error) {
      console.error("PIN account lookup failed:", error instanceof Error ? error.message : "Unknown error");
      return jsonError(`${area} sedang tidak tersedia. Coba lagi.`, 503);
    }
  }

  if (isThrottled(request, kind.scope)) return jsonError(THROTTLED_MESSAGE, 429);
  if (!owner) {
    recordPinFailure(request, kind.scope);
    return jsonError("PIN salah.", 401);
  }

  failures.delete(throttleKeys(request, kind.scope).client);
  const response = NextResponse.json({ authenticated: true }, { headers: NO_STORE });
  setSessionCookie(response, kind, owner.ownerId, owner.pinHash);
  return response;
}
