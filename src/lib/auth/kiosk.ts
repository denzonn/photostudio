import "server-only";

import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";

export const KIOSK_COOKIE = "kiosk_session";
export const KIOSK_SESSION_SECONDS = 12 * 60 * 60;

/** PIN gate is opt-in: set KIOSK_AUTH_ENABLED=true to require the kiosk PIN. */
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

function sign(expiresAt: string, secret: string) {
  return createHmac("sha256", secret).update(`kiosk.${expiresAt}`).digest("hex");
}

export function createKioskToken(now = Date.now()) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET is not configured.");
  const expiresAt = String(Math.floor(now / 1000) + KIOSK_SESSION_SECONDS);
  return `${expiresAt}.${sign(expiresAt, secret)}`;
}

export function isKioskRequest(request: Request, now = Date.now()) {
  if (!isKioskAuthEnabled()) return true;

  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) return false;

  const cookieHeader = request.headers.get("cookie") ?? "";
  const match = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${KIOSK_COOKIE}=`));
  const token = match?.slice(KIOSK_COOKIE.length + 1);
  if (!token) return false;

  const [expiresAt, signature] = token.split(".");
  if (!expiresAt || !signature || !/^\d+$/.test(expiresAt) || !/^[0-9a-f]{64}$/i.test(signature)) {
    return false;
  }
  if (Number(expiresAt) * 1000 <= now) return false;

  const expected = Buffer.from(sign(expiresAt, secret), "hex");
  const actual = Buffer.from(signature, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
