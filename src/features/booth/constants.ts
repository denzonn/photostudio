import { DOWNLOAD_FILE_NAME, MAX_PHOTO_BYTES } from "@/lib/photos/constants";

/** Output canvas size of the collage (portrait strip, 9:16). */
export const COLLAGE_WIDTH = 1620;
export const COLLAGE_HEIGHT = 2880;

/** Frame overlay drawn on top of the three photos. */
export const FRAME_SRC = "/frame-natal-2026.png";

/** Shared single source of truth with the server upload route and Supabase bucket limit. */
export const MAX_UPLOAD_BYTES = MAX_PHOTO_BYTES;
export const UPLOAD_FILE_NAME = DOWNLOAD_FILE_NAME;

/** Network timeout for a single upload / archive / QR request. */
export const REQUEST_TIMEOUT_MS = 35_000;

/** Automatic upload attempts before the user must press "retry". */
export const UPLOAD_MAX_ATTEMPTS = 3;

/** Local high-quality archive is a dev/self-hosted feature (see docs/DEPLOYMENT.md). */
export const LOCAL_ARCHIVE_ENABLED =
  process.env.NODE_ENV !== "production" ||
  process.env.NEXT_PUBLIC_LOCAL_ARCHIVE_ENABLED === "true";

export interface PhotoSlot {
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  /** Degrees, clockwise. */
  rotation: number;
}

/** Where each of the three photos sits inside the frame artwork. Tied to `public/frame-natal-2026.png`. */
export const PHOTO_SLOTS: readonly PhotoSlot[] = [
  { centerX: 720, centerY: 825, width: 1020, height: 645, rotation: -5.3 },
  { centerX: 915, centerY: 1440, width: 1035, height: 690, rotation: 4 },
  { centerX: 795, centerY: 2115, width: 1035, height: 690, rotation: -2 },
];
