import { randomBytes } from "node:crypto";

/** Creates an unguessable 22-char alphanumeric slug (~131 bits of entropy). */
export function createPhotoSlug() {
  let slug = "";
  while (slug.length < 22) {
    slug += randomBytes(32).toString("base64").replace(/[^a-zA-Z0-9]/g, "");
  }
  return slug.slice(0, 22);
}

/** True when the buffer starts with the JPEG magic bytes (FF D8 FF). */
export function hasJpegSignature(bytes: Uint8Array) {
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}
