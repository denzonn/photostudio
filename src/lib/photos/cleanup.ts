import "server-only";

import { PHOTOS_BUCKET, THUMB_SUFFIX } from "@/lib/photos/constants";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const DELETE_BATCH_SIZE = 100;
const MAX_EXPIRED_ROUNDS = 20;
const ORPHAN_MIN_AGE_MS = 60 * 60 * 1000;
const ORPHAN_LOOKUP_CHUNK = 100;
const LIST_PAGE_SIZE = 1000;

export interface CleanupSummary {
  deleted: number;
  orphans: number;
}

/**
 * Deletes expired photos (storage objects + DB rows) and removes orphaned storage
 * objects older than 1 hour that have no matching metadata row.
 * Also serves as a daily keep-alive so the free Supabase project is not paused.
 */
export async function runPhotoCleanup(): Promise<CleanupSummary> {
  const supabase = createSupabaseAdminClient();
  let deleted = 0;

  for (let round = 0; round < MAX_EXPIRED_ROUNDS; round += 1) {
    const { data: expired, error } = await supabase
      .from("photos")
      .select("id,storage_path,thumb_path")
      .lte("expires_at", new Date().toISOString())
      .limit(DELETE_BATCH_SIZE);

    if (error) throw new Error(error.message);
    if (!expired || expired.length === 0) break;

    const { error: removeError } = await supabase.storage
      .from(PHOTOS_BUCKET)
      .remove(expired.flatMap((photo) => (photo.thumb_path ? [photo.storage_path, photo.thumb_path] : [photo.storage_path])));
    if (removeError) throw new Error(removeError.message);

    const { error: deleteError } = await supabase
      .from("photos")
      .delete()
      .in("id", expired.map((photo) => photo.id));
    if (deleteError) throw new Error(deleteError.message);

    deleted += expired.length;
    if (expired.length < DELETE_BATCH_SIZE) break;
  }

  const orphans = await removeOrphanedObjects(supabase);
  return { deleted, orphans };
}

/** Orphan sweep over every event folder. */
async function removeOrphanedObjects(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
): Promise<number> {
  const { data: events, error } = await supabase.from("events").select("id");
  if (error) {
    console.error("Orphan sweep event lookup failed:", error.message);
    return 0;
  }

  let orphans = 0;
  for (const event of events) orphans += await removeOrphansInFolder(supabase, event.id);
  return orphans;
}

async function removeOrphansInFolder(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  eventId: string,
): Promise<number> {
  const cutoff = Date.now() - ORPHAN_MIN_AGE_MS;
  const candidatePaths: string[] = [];
  // List every page before deleting anything, so removals do not shift the offsets.
  for (let offset = 0; ; offset += LIST_PAGE_SIZE) {
    const { data: objects, error: listError } = await supabase.storage
      .from(PHOTOS_BUCKET)
      .list(eventId, { limit: LIST_PAGE_SIZE, offset, sortBy: { column: "name", order: "asc" } });
    if (listError) {
      console.error("Orphan sweep listing failed:", listError.message);
      return 0;
    }

    for (const object of objects) {
      // `updated_at`: a retried upload overwrites its old file and may still be inserting its row.
      const writtenAt = object.updated_at ?? object.created_at;
      if (writtenAt && Date.parse(writtenAt) < cutoff) candidatePaths.push(`${eventId}/${object.name}`);
    }
    if (objects.length < LIST_PAGE_SIZE) break;
  }

  let orphans = 0;
  // Query in small chunks so PostgREST `.in(...)` stays well below URL length limits.
  for (let offset = 0; offset < candidatePaths.length; offset += ORPHAN_LOOKUP_CHUNK) {
    const chunk = candidatePaths.slice(offset, offset + ORPHAN_LOOKUP_CHUNK);
    const { data: known, error: knownError } = await supabase
      .from("photos")
      .select("storage_path")
      .in("storage_path", [...new Set(chunk.map(mainPath))]);

    if (knownError) {
      console.error("Orphan sweep photo lookup failed:", knownError.message);
      continue;
    }

    const knownPaths = new Set(known.map((row) => row.storage_path));
    // A thumbnail belongs to `<slug>.jpg`; it is an orphan only when that collage row is gone.
    const orphanPaths = chunk.filter((path) => !knownPaths.has(mainPath(path)));
    if (orphanPaths.length === 0) continue;

    const { error: removeError } = await supabase.storage.from(PHOTOS_BUCKET).remove(orphanPaths);
    if (removeError) console.error("Orphan removal failed:", removeError.message);
    else orphans += orphanPaths.length;
  }

  return orphans;
}

const mainPath = (path: string) =>
  path.endsWith(THUMB_SUFFIX) ? `${path.slice(0, -THUMB_SUFFIX.length)}.jpg` : path;
