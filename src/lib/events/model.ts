/** Event model shared by the server and the browser. Keep free of server-only imports. */

import { BUILTIN_TEMPLATE } from "@/lib/templates/model";

/** What the kiosk sees (no gallery code: that one is admin-only). */
export interface KioskEvent {
  id: string;
  name: string;
  templateId: string;
  isActive: boolean;
  retentionDays: number;
}

/** What /master sees. */
export interface AdminEvent extends KioskEvent {
  galleryCode: string;
  photoCount: number;
  /** Photobooth admin who owns it; null = main admin. */
  ownerName: string | null;
}

export interface GalleryPhoto {
  slug: string;
  thumbUrl: string;
  createdAt: string;
}

export interface GalleryPage {
  eventName: string;
  photos: GalleryPhoto[];
  /** Pass back as `?before=` to load older photos; null when there are no more. */
  nextCursor: string | null;
}

export const MAX_EVENT_NAME = 120;
export const GALLERY_CODE_PATTERN = /^[0-9a-f]{24}$/;
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseEventName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name.length >= 1 && name.length <= MAX_EVENT_NAME ? name : null;
}

/** Days a photo stays downloadable; same bounds as the `events.retention_days` check. */
export function parseRetentionDays(value: unknown): number | null {
  const days = typeof value === "string" ? Number(value) : value;
  return typeof days === "number" && Number.isInteger(days) && days >= 1 && days <= 30 ? days : null;
}

/** Template ids are the built-in id or a template row UUID (lowercased: `events.template_id` is compared as text). */
export function parseTemplateId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value === BUILTIN_TEMPLATE.id || UUID_PATTERN.test(value) ? value.toLowerCase() : null;
}
