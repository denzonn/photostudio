import { DOWNLOAD_FILE_NAME, MAX_PHOTO_BYTES } from "@/lib/photos/constants";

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
