/** Supabase Storage bucket that holds the collages (private). */
export const PHOTOS_BUCKET = "photos";

/** Gallery thumbnail object: `<event>/<slug>_thumb.jpg`, next to `<event>/<slug>.jpg`. */
export const THUMB_SUFFIX = "_thumb.jpg";

/** Max collage size. Must match the bucket `file_size_limit` in supabase/migrations. */
export const MAX_PHOTO_BYTES = 1_048_576;

/** Slugs are 22 random alphanumeric characters (also enforced by a DB check constraint). */
export const PHOTO_SLUG_PATTERN = /^[0-9A-Za-z]{22}$/;

/** Anti-abuse: uploads accepted per rolling minute for one event. */
export const MAX_UPLOADS_PER_MINUTE = 20;

/** Lifetime of the signed URL behind the QR / `/p/<slug>` link. */
export const VIEW_URL_SECONDS = 600;

/** Lifetime of the signed URL behind the forced-download endpoint. */
export const DOWNLOAD_URL_SECONDS = 300;

export const DOWNLOAD_FILE_NAME = "photobooth-ppgt-natal-2026.jpg";
