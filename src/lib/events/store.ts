import "server-only";

import { PHOTOS_BUCKET } from "@/lib/photos/constants";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  GALLERY_CODE_PATTERN,
  UUID_PATTERN,
  type AdminEvent,
  type GalleryPage,
  type KioskEvent,
} from "./model";

export type EventResult =
  | { ok: true; event: AdminEvent }
  | { ok: false; status: 400 | 404 | 502 | 503; error: string };

interface EventRow {
  id: string;
  name: string;
  template_id: string;
  is_active: boolean;
  retention_days: number;
  gallery_code: string;
  photos?: { count: number }[];
}

const COLUMNS = "id,name,template_id,is_active,retention_days,gallery_code";
const GALLERY_PAGE_SIZE = 48;
const THUMB_URL_SECONDS = 60 * 60;
const UNAVAILABLE = { ok: false, status: 503, error: "API acara sedang tidak tersedia." } as const;

const toKiosk = (row: EventRow): KioskEvent => ({
  id: row.id,
  name: row.name,
  templateId: row.template_id,
  isActive: row.is_active,
  retentionDays: row.retention_days,
});

const toAdmin = (row: EventRow): AdminEvent => ({
  ...toKiosk(row),
  galleryCode: row.gallery_code,
  photoCount: row.photos?.[0]?.count ?? 0,
});

function logError(label: string, error: unknown) {
  const message = typeof error === "object" && error !== null && "message" in error ? error.message : error;
  console.error(`${label}:`, String(message));
}

/** Newest first. Throws when the DB is unreachable (callers turn it into 503). */
export async function listKioskEvents(): Promise<KioskEvent[]> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("events")
    .select(COLUMNS)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data as EventRow[]).map(toKiosk);
}

export async function listAdminEvents(): Promise<AdminEvent[]> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("events")
    .select(`${COLUMNS},photos(count)`)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data as EventRow[]).map(toAdmin);
}

export async function createEvent(input: {
  name: string;
  templateId: string;
  retentionDays: number;
}): Promise<EventResult> {
  try {
    const supabase = createSupabaseAdminClient();
    const { data, error } = await supabase
      .from("events")
      .insert({ name: input.name, template_id: input.templateId, retention_days: input.retentionDays })
      .select(COLUMNS)
      .single();
    if (error || !data) {
      logError("Event insert failed", error ?? "no row");
      return { ok: false, status: 502, error: "Event belum dapat disimpan." };
    }
    return { ok: true, event: toAdmin(data as EventRow) };
  } catch (error) {
    logError("Event create failed", error);
    return UNAVAILABLE;
  }
}

export async function updateEvent(
  id: string,
  changes: { name?: string; templateId?: string; isActive?: boolean; retentionDays?: number },
): Promise<EventResult> {
  if (!UUID_PATTERN.test(id)) return { ok: false, status: 404, error: "Event tidak ditemukan." };

  const row: Record<string, unknown> = {};
  if (changes.name !== undefined) row.name = changes.name;
  if (changes.templateId !== undefined) row.template_id = changes.templateId;
  if (changes.isActive !== undefined) row.is_active = changes.isActive;
  if (changes.retentionDays !== undefined) row.retention_days = changes.retentionDays;

  try {
    const supabase = createSupabaseAdminClient();
    const { data, error } = await supabase
      .from("events")
      .update(row)
      .eq("id", id)
      .select(`${COLUMNS},photos(count)`)
      .maybeSingle();
    if (error) {
      logError("Event update failed", error);
      return { ok: false, status: 502, error: "Event belum dapat disimpan." };
    }
    if (!data) return { ok: false, status: 404, error: "Event tidak ditemukan." };
    return { ok: true, event: toAdmin(data as EventRow) };
  } catch (error) {
    logError("Event update failed", error);
    return UNAVAILABLE;
  }
}

/** True when an event still uses the template (it must not be deleted then). */
export async function isTemplateInUse(templateId: string): Promise<boolean> {
  const supabase = createSupabaseAdminClient();
  const { count, error } = await supabase
    .from("events")
    .select("id", { count: "exact", head: true })
    .eq("template_id", templateId);
  if (error) throw new Error(error.message);
  return (count ?? 0) > 0;
}

export type GalleryResult =
  | { ok: true; page: GalleryPage }
  | { ok: false; status: 404 | 503; error: string };

/**
 * One page of an event's downloadable photos, newest first, with short-lived signed thumbnail URLs.
 * Photos without a thumbnail (uploaded before thumbnails existed) fall back to the full collage.
 */
export async function getGalleryPage(code: string, before: string | null): Promise<GalleryResult> {
  const notFound = { ok: false, status: 404, error: "Galeri tidak ditemukan." } as const;
  if (!GALLERY_CODE_PATTERN.test(code)) return notFound;

  try {
    const supabase = createSupabaseAdminClient();
    const { data: event, error: eventError } = await supabase
      .from("events")
      .select("id,name")
      .eq("gallery_code", code)
      .maybeSingle();
    if (eventError) throw new Error(eventError.message);
    if (!event) return notFound;

    let query = supabase
      .from("photos")
      .select("slug,storage_path,thumb_path,created_at")
      .eq("event_id", event.id)
      .eq("status", "ready")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(GALLERY_PAGE_SIZE + 1);
    if (before && !Number.isNaN(Date.parse(before))) query = query.lt("created_at", before);

    const { data: rows, error: photosError } = await query;
    if (photosError) throw new Error(photosError.message);

    const pageRows = rows.slice(0, GALLERY_PAGE_SIZE);
    const paths = pageRows.map((row) => row.thumb_path || row.storage_path);
    const signed = paths.length
      ? await supabase.storage.from(PHOTOS_BUCKET).createSignedUrls(paths, THUMB_URL_SECONDS)
      : { data: [], error: null };
    if (signed.error) throw new Error(signed.error.message);

    const urls = new Map(signed.data.map((item) => [item.path, item.signedUrl]));
    const photos = pageRows
      .map((row, index) => ({ slug: row.slug, thumbUrl: urls.get(paths[index]) ?? "", createdAt: row.created_at }))
      .filter((photo) => photo.thumbUrl);

    return {
      ok: true,
      page: {
        eventName: event.name,
        photos,
        nextCursor: rows.length > GALLERY_PAGE_SIZE ? pageRows[pageRows.length - 1].created_at : null,
      },
    };
  } catch (error) {
    logError("Gallery lookup failed", error);
    return { ok: false, status: 503, error: "Galeri sedang tidak tersedia. Coba lagi nanti." };
  }
}
