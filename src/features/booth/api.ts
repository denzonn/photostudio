import QRCode from "qrcode";
import { REQUEST_TIMEOUT_MS, UPLOAD_FILE_NAME, UPLOAD_MAX_ATTEMPTS } from "./constants";

/**
 * Browser-side client for the booth's API routes (see docs/API.md).
 * Pure functions: no React state; the component decides what to do with results.
 */

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await response.json();
    return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const text = (body: Record<string, unknown>, key: string) =>
  typeof body[key] === "string" ? (body[key] as string) : "";

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

interface UploadExtra {
  eventId: string;
  thumb: Blob | null;
  /** Share path of this session's earlier upload, which a retake replaces in the gallery. */
  replaces: string;
}

async function postImage(url: string, blob: Blob, extra?: UploadExtra) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const formData = new FormData();
    formData.append("image", blob, UPLOAD_FILE_NAME);
    if (extra) {
      formData.append("eventId", extra.eventId);
      if (extra.thumb) formData.append("thumb", extra.thumb, "thumb.jpg");
      const replaces = SHARE_PATH_PATTERN.exec(extra.replaces)?.[1];
      if (replaces) formData.append("replaces", replaces);
    }
    const response = await fetch(url, { method: "POST", body: formData, signal: controller.signal });
    return { response, body: await readJson(response) };
  } finally {
    window.clearTimeout(timeout);
  }
}

export type UploadResult =
  | { ok: true; sharePath: string; expiresAt: string }
  | { ok: false; error: string };

/**
 * Uploads the collage to `POST /api/photos`, retrying network errors, 5xx and 429
 * with backoff. Returns `null` if `isCancelled()` becomes true (a newer session replaced it).
 */
export async function uploadCollage(
  blob: Blob,
  extra: UploadExtra,
  isCancelled: () => boolean,
): Promise<UploadResult | null> {
  let lastError = "Kolase belum tersimpan di server.";

  for (let attempt = 1; attempt <= UPLOAD_MAX_ATTEMPTS; attempt += 1) {
    if (isCancelled()) return null;

    let retryable = true;
    try {
      const { response, body } = await postImage("/api/photos", blob, extra);
      const sharePath = text(body, "sharePath");
      if (response.ok && sharePath) {
        return isCancelled() ? null : { ok: true, sharePath, expiresAt: text(body, "expiresAt") };
      }

      lastError =
        text(body, "error") ||
        (response.status >= 500 ? "Server sedang sibuk." : "Kolase belum tersimpan di server.");
      // The server's message says to reload, which would lose the photos (memory only).
      if (response.status === 401) {
        lastError =
          "Sesi kiosk berakhir. Jangan muat ulang halaman ini. Buka /setup di tab baru, masukkan PIN, lalu kembali ke sini dan coba simpan lagi lewat tombol QR.";
      }
      // Auth, quota and validation errors will not succeed on retry (except 429).
      retryable = response.status >= 500 || response.status === 429;
    } catch {
      lastError = "Koneksi internet bermasalah.";
    }

    if (!retryable || attempt === UPLOAD_MAX_ATTEMPTS) break;
    await sleep(attempt * 2000);
  }

  return isCancelled() ? null : { ok: false, error: lastError };
}

export type ArchiveResult = { ok: true } | { ok: false; error: string };

/** Saves the high-quality copy to `archive_photo/` via `POST /api/photos/archive` (local only). */
export async function saveArchive(blob: Blob): Promise<ArchiveResult> {
  try {
    const { response, body } = await postImage("/api/photos/archive", blob);
    if (response.ok && text(body, "fileName")) return { ok: true };
    return { ok: false, error: text(body, "error") || "Kolase tidak dapat disimpan ke archive_photo." };
  } catch {
    return { ok: false, error: "Koneksi ke server lokal bermasalah." };
  }
}

const LOCAL_HOST_PATTERN = /^(localhost|127\.0\.0\.1|\[::1\])$/;
const SHARE_PATH_PATTERN = /^\/api\/photos\/([0-9A-Za-z]{22})\/share$/;

/**
 * Resolves what the QR code should encode.
 * - Public host: permanent `/p/<slug>` link (server mints a fresh signed URL per scan).
 * - Localhost: a phone cannot reach it, so fall back to a short-lived Supabase signed URL.
 */
export async function resolveShareLink(
  sharePath: string,
  expiresAt: string,
): Promise<{ url: string; expiresAt: string }> {
  const slug = SHARE_PATH_PATTERN.exec(sharePath)?.[1];
  if (slug && !LOCAL_HOST_PATTERN.test(window.location.hostname)) {
    return { url: `${window.location.origin}/p/${slug}`, expiresAt };
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(sharePath, { signal: controller.signal });
    const body = await readJson(response);
    const url = text(body, "url");
    if (!response.ok || !url) throw new Error("Tautan foto tidak tersedia.");
    return { url, expiresAt: text(body, "expiresAt") };
  } finally {
    window.clearTimeout(timeout);
  }
}

export function createQrDataUrl(url: string) {
  return QRCode.toDataURL(url, {
    width: 240,
    margin: 2,
    errorCorrectionLevel: "M",
    color: { dark: "#29231f", light: "#fffdf8" },
  });
}
