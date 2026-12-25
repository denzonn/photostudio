import "server-only";

import { withScope, ownerForNewRow, type DataScope } from "@/lib/auth/scope";
import { PHOTOS_BUCKET, PHOTO_SLUG_PATTERN } from "@/lib/photos/constants";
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
  owner_id: string | null;
  photos?: { count: number }[];
  admins?: { name: string } | { name: string }[] | null;
}

const COLUMNS = "id,name,template_id,is_active,retention_days,gallery_code,owner_id";
const ADMIN_COLUMNS = `${COLUMNS},photos(count),admins(name)`;
const GALLERY_PAGE_SIZE = 48;
/** `<created_at>_<slug>`; a bare timestamp (cursor of an already open page) still works. */
const CURSOR_PATTERN = /^(\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:\d{2}))(?:_([0-9A-Za-z]{22}))?$/;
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
  ownerName: (Array.isArray(row.admins) ? row.admins[0]?.name : row.admins?.name) ?? null,
});

function logError(label: string, error: unknown) {
  const message = typeof error === "object" && error !== null && "message" in error ? error.message : error;
  console.error(`${label}:`, String(message));
}

/** The kiosk owner's events, newest first. Throws when the DB is unreachable (callers turn it into 503). */
export async function listKioskEvents(scope: DataScope): Promise<KioskEvent[]> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await withScope(supabase.from("events").select(COLUMNS), scope)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data as unknown as EventRow[]).map(toKiosk);
}

export async function listAdminEvents(scope: DataScope): Promise<AdminEvent[]> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await withScope(supabase.from("events").select(ADMIN_COLUMNS), scope)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data as unknown as EventRow[]).map(toAdmin);
}

/** The caller must have checked that the template is visible to `scope`. */
export async function createEvent(
  input: { name: string; templateId: string; retentionDays: number },
  scope: DataScope,
): Promise<EventResult> {
  try {
    const supabase = createSupabaseAdminClient();
    const { data, error } = await supabase
      .from("events")
      .insert({
        name: input.name,
        template_id: input.templateId,
        retention_days: input.retentionDays,
        owner_id: ownerForNewRow(scope),
      })
      .select(ADMIN_COLUMNS)
      .single();
    if (error || !data) {
      logError("Event insert failed", error ?? "no row");
      return { ok: false, status: 502, error: "Event belum dapat disimpan." };
    }
    return { ok: true, event: toAdmin(data as unknown as EventRow) };
  } catch (error) {
    logError("Event create failed", error);
    return UNAVAILABLE;
  }
}

/** Events outside `scope` answer 404 (their existence is not revealed). */
export async function updateEvent(
  id: string,
  changes: { name?: string; templateId?: string; isActive?: boolean; retentionDays?: number },
  scope: DataScope,
): Promise<EventResult> {
  if (!UUID_PATTERN.test(id)) return { ok: false, status: 404, error: "Event tidak ditemukan." };

  const row: Record<string, unknown> = {};
  if (changes.name !== undefined) row.name = changes.name;
  if (changes.templateId !== undefined) row.template_id = changes.templateId;
  if (changes.isActive !== undefined) row.is_active = changes.isActive;
  if (changes.retentionDays !== undefined) row.retention_days = changes.retentionDays;

  try {
    const supabase = createSupabaseAdminClient();
    const { data, error } = await withScope(supabase.from("events").update(row).eq("id", id), scope)
      .select(ADMIN_COLUMNS)
      .maybeSingle();
    if (error) {
      logError("Event update failed", error);
      return { ok: false, status: 502, error: "Event belum dapat disimpan." };
    }
    if (!data) return { ok: false, status: 404, error: "Event tidak ditemukan." };
    return { ok: true, event: toAdmin(data as unknown as EventRow) };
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
    .eq("template_id", templateId.toLowerCase());
  if (error) throw new Error(error.message);
  return (count ?? 0) > 0;
}

/** True when this event (inside `scope`) already has this template. */
export async function eventUsesTemplate(id: string, templateId: string, scope: DataScope): Promise<boolean> {
  if (!UUID_PATTERN.test(id)) return false;
  const supabase = createSupabaseAdminClient();
  const { data, error } = await withScope(
    supabase.from("events").select("id").eq("id", id).eq("template_id", templateId),
    scope,
  ).maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}

export type GalleryResult =
  | { ok: true; page: GalleryPage }
  | { ok: false; status: 404 | 503; error: string };

/**
 * One page of an event's downloadable photos, newest first, with short-lived signed thumbnail URLs.
 * Photos without a thumbnail (uploaded before thumbnails existed) fall back to the full collage.
 */
export async function getGalleryPage(
  key: { galleryCode: string } | { eventId: string; scope: DataScope },
  before: string | null,
): Promise<GalleryResult> {
  const notFound = { ok: false, status: 404, error: "Galeri tidak ditemukan." } as const;
  const [column, value, pattern] =
    "galleryCode" in key
      ? (["gallery_code", key.galleryCode, GALLERY_CODE_PATTERN] as const)
      : (["id", key.eventId, UUID_PATTERN] as const);
  if (!pattern.test(value)) return notFound;

  try {
    const supabase = createSupabaseAdminClient();
    const lookup = supabase.from("events").select("id,name").eq(column, value);
    const { data: event, error: eventError } = await ("scope" in key ? withScope(lookup, key.scope) : lookup)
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
      .order("slug", { ascending: false })
      .limit(GALLERY_PAGE_SIZE + 1);
    const [, time, slug] = CURSOR_PATTERN.exec(before ?? "") ?? [];
    if (time && !Number.isNaN(Date.parse(time))) {
      // Slug breaks ties, so photos saved in the same millisecond are not skipped at a page boundary.
      query = slug
        ? query.lte("created_at", time).or(`created_at.lt."${time}",slug.lt.${slug}`)
        : query.lt("created_at", time);
    }

    const { data: rows, error: photosError } = await query;
    if (photosError) throw new Error(photosError.message);

    const pageRows = rows.slice(0, GALLERY_PAGE_SIZE);
    const last = pageRows[pageRows.length - 1];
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
        nextCursor: rows.length > GALLERY_PAGE_SIZE ? `${last.created_at}_${last.slug}` : null,
      },
    };
  } catch (error) {
    logError("Gallery lookup failed", error);
    return { ok: false, status: 503, error: "Galeri sedang tidak tersedia. Coba lagi nanti." };
  }
}

export const MAX_DELETE_PHOTOS = 100;

export type DeletePhotosResult =
  | { ok: true; deleted: number }
  | { ok: false; status: 400 | 404 | 502 | 503; error: string };

/**
 * Permanently deletes photos of one event (admin). Rows go first, so the photos vanish from the
 * gallery and their QR links at once; storage files are removed next (the daily cleanup sweeps any
 * file this misses). Slugs of other events are ignored.
 */
export async function deleteEventPhotos(
  eventId: string,
  slugs: string[],
  scope: DataScope,
): Promise<DeletePhotosResult> {
  if (!UUID_PATTERN.test(eventId)) return { ok: false, status: 404, error: "Event tidak ditemukan." };
  if (slugs.length === 0 || slugs.length > MAX_DELETE_PHOTOS || !slugs.every((slug) => PHOTO_SLUG_PATTERN.test(slug))) {
    return { ok: false, status: 400, error: `Pilih 1–${MAX_DELETE_PHOTOS} foto yang valid.` };
  }

  try {
    const supabase = createSupabaseAdminClient();
    const { data: event, error: eventError } = await withScope(
      supabase.from("events").select("id").eq("id", eventId),
      scope,
    ).maybeSingle();
    if (eventError) throw new Error(eventError.message);
    if (!event) return { ok: false, status: 404, error: "Event tidak ditemukan." };

    const { data: rows, error } = await supabase
      .from("photos")
      .delete()
      .eq("event_id", eventId)
      .in("slug", slugs)
      .select("storage_path,thumb_path");
    if (error) {
      logError("Photo delete failed", error);
      return { ok: false, status: 502, error: "Foto belum dapat dihapus." };
    }

    const paths = rows.flatMap((row) => (row.thumb_path ? [row.storage_path, row.thumb_path] : [row.storage_path]));
    if (paths.length) {
      const { error: removeError } = await supabase.storage.from(PHOTOS_BUCKET).remove(paths);
      if (removeError) logError("Photo file removal failed (cleanup will retry)", removeError);
    }
    return { ok: true, deleted: rows.length };
  } catch (error) {
    logError("Photo delete failed", error);
    return UNAVAILABLE;
  }
}
