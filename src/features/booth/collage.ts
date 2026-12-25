import type { PhotoTemplate, TemplateSlot } from "@/lib/templates/model";
import { MAX_UPLOAD_BYTES, REQUEST_TIMEOUT_MS } from "./constants";

const THUMB_WIDTH = 480;

function openImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    // Uploaded frames live on Supabase Storage; without CORS the canvas could not be exported.
    image.crossOrigin = "anonymous";
    const fail = () => reject(new Error("Gambar tidak dapat dimuat."));
    // A stalled frame download fires neither event and would leave the booth composing forever.
    const timeout = window.setTimeout(fail, REQUEST_TIMEOUT_MS);
    image.onload = () => {
      window.clearTimeout(timeout);
      resolve(image);
    };
    image.onerror = () => {
      window.clearTimeout(timeout);
      fail();
    };
    image.src = source;
  });
}

/**
 * Draws `image` cropped to cover `slot` (center-crop), rotated around the slot center.
 * Clipped to the slot: without it the overflow of a scaled photo (a portrait phone frame in a
 * landscape slot overflows by hundreds of px) spills over neighbouring slots and later photos
 * paint over earlier ones.
 */
function drawPhoto(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  slot: TemplateSlot,
  frame: { width: number; height: number },
) {
  const slotWidth = slot.w * frame.width;
  const slotHeight = slot.h * frame.height;
  const scale = Math.max(slotWidth / image.width, slotHeight / image.height);
  const width = image.width * scale;
  const height = image.height * scale;

  context.save();
  context.translate(slot.cx * frame.width, slot.cy * frame.height);
  context.rotate((slot.rotation * Math.PI) / 180);
  context.beginPath();
  context.rect(-slotWidth / 2, -slotHeight / 2, slotWidth, slotHeight);
  context.clip();
  context.drawImage(image, -width / 2, -height / 2, width, height);
  context.restore();
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

/** Returns the first JPEG (highest quality first) that fits the upload limit, or null. */
async function encodeWithinLimit(canvas: HTMLCanvasElement, qualities: readonly number[]) {
  for (const quality of qualities) {
    const blob = await canvasToJpeg(canvas, quality);
    if (blob && blob.size <= MAX_UPLOAD_BYTES) return blob;
  }
  return null;
}

function downscale(source: HTMLCanvasElement, ratio: number) {
  const target = document.createElement("canvas");
  target.width = Math.round(source.width * ratio);
  target.height = Math.round(source.height * ratio);
  target.getContext("2d")?.drawImage(source, 0, 0, target.width, target.height);
  return target;
}

export interface Collage {
  /** Small JPEG (<= 1 MiB) for Supabase; null if it could not be made small enough. */
  uploadBlob: Blob | null;
  /** High-quality JPEG for the local archive; null when not requested or encoding failed. */
  archiveBlob: Blob | null;
  /** ~480px-wide JPEG for the event gallery; null if encoding failed (gallery falls back). */
  thumbBlob: Blob | null;
}

/**
 * Composes the photos (one per template slot) + frame into one collage and encodes it.
 * Upload copy: quality ladder, then a 75% downscale fallback so it always fits the bucket limit.
 */
export async function composeCollage(
  photos: string[],
  template: PhotoTemplate,
  includeArchive: boolean,
): Promise<Collage> {
  const [photoImages, frame] = await Promise.all([
    Promise.all(photos.map(openImage)),
    openImage(template.frameUrl),
  ]);

  const canvas = document.createElement("canvas");
  canvas.width = template.width;
  canvas.height = template.height;

  const context = canvas.getContext("2d");
  if (!context) throw new Error("Kolase tidak dapat disiapkan di browser ini.");

  context.fillStyle = "#eee7db";
  context.fillRect(0, 0, canvas.width, canvas.height);
  photoImages.forEach((image, index) => drawPhoto(context, image, template.slots[index], canvas));
  context.drawImage(frame, 0, 0, canvas.width, canvas.height);

  const uploadBlob =
    (await encodeWithinLimit(canvas, [0.9, 0.82, 0.74, 0.66, 0.58, 0.5])) ??
    (await encodeWithinLimit(downscale(canvas, 0.75), [0.8, 0.7, 0.6, 0.5, 0.4]));

  const archiveBlob = includeArchive ? await canvasToJpeg(canvas, 0.94) : null;
  const thumbBlob = await canvasToJpeg(downscale(canvas, Math.min(1, THUMB_WIDTH / canvas.width)), 0.75);

  return { uploadBlob, archiveBlob, thumbBlob };
}

/** Grabs the current video frame as a JPEG data URL, or null when the frame is unusable. */
export function captureFrame(video: HTMLVideoElement): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.getContext("2d");
  if (!context || canvas.width === 0 || canvas.height === 0) return null;

  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.92);
}
