import { createHmac } from "node:crypto";

/**
 * Unguessable 22-char alphanumeric slug (~131 bits). Keyed hash of event + image, so a client retry
 * of the same collage (e.g. the response was lost) gets the same slug instead of a duplicate photo.
 */
export function createPhotoSlug(eventId: string, bytes: Uint8Array) {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET is not configured.");
  return createHmac("sha512", secret)
    .update(`photo.${eventId}.`)
    .update(bytes)
    .digest("base64")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 22);
}

/** True when the buffer starts with the JPEG magic bytes (FF D8 FF). */
export function hasJpegSignature(bytes: Uint8Array) {
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}
