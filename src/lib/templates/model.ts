/**
 * Photo template model, shared by the server (validation) and the browser (collage, editor).
 * Keep this file free of server-only imports.
 */

/** One photo hole. All values are fractions of the frame: cx/w of its width, cy/h of its height. */
export interface TemplateSlot {
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** Degrees, clockwise. */
  rotation: number;
}

export interface PhotoTemplate {
  id: string;
  name: string;
  frameUrl: string;
  /** Frame (and collage) size in pixels. */
  width: number;
  height: number;
  slots: TemplateSlot[];
  builtin: boolean;
}

export const TEMPLATES_BUCKET = "templates";
/** Must match the `templates` bucket `file_size_limit` in supabase/migrations. */
export const MAX_FRAME_BYTES = 5_242_880;
export const MIN_FRAME_SIDE = 300;
export const MAX_FRAME_SIDE = 3000;
export const MAX_TEMPLATE_SLOTS = 6;
export const MAX_TEMPLATE_NAME = 80;

/** The original Christmas frame, shipped in `public/`. Always available, never editable. */
export const BUILTIN_TEMPLATE: PhotoTemplate = {
  id: "builtin-natal-2026",
  name: "Natal 2026 (bawaan)",
  frameUrl: "/frame-natal-2026.png",
  width: 1620,
  height: 2880,
  slots: [
    { cx: 720 / 1620, cy: 825 / 2880, w: 1020 / 1620, h: 645 / 2880, rotation: -5.3 },
    { cx: 915 / 1620, cy: 1440 / 2880, w: 1035 / 1620, h: 690 / 2880, rotation: 4 },
    { cx: 795 / 1620, cy: 2115 / 2880, w: 1035 / 1620, h: 690 / 2880, rotation: -2 },
  ],
  builtin: true,
};

const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;

/** Returns validated slots (copied, extra keys dropped) or null. Accepts an array or a JSON string. */
export function parseSlots(value: unknown): TemplateSlot[] | null {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_TEMPLATE_SLOTS) return null;

  const slots: TemplateSlot[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) return null;
    const { cx, cy, w, h, rotation } = item as Record<string, unknown>;
    if (
      !inRange(cx, 0, 1) ||
      !inRange(cy, 0, 1) ||
      !inRange(w, 0.01, 1.5) ||
      !inRange(h, 0.01, 1.5) ||
      !inRange(rotation, -180, 180)
    ) {
      return null;
    }
    slots.push({ cx, cy, w, h, rotation });
  }
  return slots;
}

export function parseName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name.length >= 1 && name.length <= MAX_TEMPLATE_NAME ? name : null;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * Reads size and transparency from a PNG header; null when the bytes are not a PNG.
 * `hasAlpha`: colour type with alpha (4, 6) or a `tRNS` chunk before the image data.
 * A frame without alpha would cover the photos completely.
 */
export function readPngInfo(
  bytes: Uint8Array,
): { width: number; height: number; hasAlpha: boolean } | null {
  if (bytes.length < 26 || PNG_SIGNATURE.some((byte, index) => bytes[index] !== byte)) return null;
  // IHDR must be the first chunk: length(4) "IHDR"(4) width(4) height(4) depth(1) colourType(1).
  if (String.fromCharCode(...bytes.subarray(12, 16)) !== "IHDR") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const colourType = bytes[25];
  let hasAlpha = colourType === 4 || colourType === 6;

  // Walk the chunks up to the first IDAT looking for tRNS (palette / RGB with a transparent colour).
  for (let offset = 8; !hasAlpha && offset + 8 <= bytes.length; ) {
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (type === "tRNS") hasAlpha = true;
    if (type === "IDAT" || type === "IEND") break;
    offset += 12 + view.getUint32(offset);
  }

  return { width: view.getUint32(16), height: view.getUint32(20), hasAlpha };
}
