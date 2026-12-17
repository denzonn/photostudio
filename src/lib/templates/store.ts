import "server-only";

import { randomUUID } from "node:crypto";
import { ownerForNewRow, withScope, type DataScope } from "@/lib/auth/scope";
import { isTemplateInUse } from "@/lib/events/store";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  BUILTIN_TEMPLATE,
  TEMPLATES_BUCKET,
  type PhotoTemplate,
  type TemplateSlot,
} from "./model";

export type TemplateResult =
  | { ok: true; template?: PhotoTemplate }
  | { ok: false; status: 400 | 404 | 409 | 502 | 503; error: string };

interface TemplateRow {
  id: string;
  name: string;
  frame_path: string;
  width: number;
  height: number;
  slots: TemplateSlot[];
}

const COLUMNS = "id,name,frame_path,width,height,slots";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNAVAILABLE = { ok: false, status: 503, error: "API template sedang tidak tersedia." } as const;
const BUILTIN_LOCKED = { ok: false, status: 400, error: "Template bawaan tidak dapat diubah." } as const;
const NOT_FOUND = { ok: false, status: 404, error: "Template tidak ditemukan." } as const;

function toTemplate(supabase: ReturnType<typeof createSupabaseAdminClient>, row: TemplateRow): PhotoTemplate {
  const { publicUrl } = supabase.storage.from(TEMPLATES_BUCKET).getPublicUrl(row.frame_path).data;
  return {
    id: row.id,
    name: row.name,
    frameUrl: publicUrl,
    width: row.width,
    height: row.height,
    slots: row.slots,
    builtin: false,
  };
}

/**
 * Built-in template first, then the uploaded ones `scope` may use (oldest first).
 * Falls back to built-in only on DB errors.
 */
export async function listTemplates(scope: DataScope): Promise<PhotoTemplate[]> {
  try {
    const supabase = createSupabaseAdminClient();
    const { data, error } = await withScope(supabase.from("templates").select(COLUMNS), scope)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return [BUILTIN_TEMPLATE, ...(data as TemplateRow[]).map((row) => toTemplate(supabase, row))];
  } catch (error) {
    console.error("Template list failed:", error instanceof Error ? error.message : "Unknown error");
    return [BUILTIN_TEMPLATE];
  }
}

/** True for the built-in template and for uploaded templates inside `scope`. */
export async function isTemplateVisible(id: string, scope: DataScope): Promise<boolean> {
  if (id === BUILTIN_TEMPLATE.id) return true;
  if (!UUID_PATTERN.test(id)) return false;
  const supabase = createSupabaseAdminClient();
  const { data, error } = await withScope(supabase.from("templates").select("id").eq("id", id), scope).maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}

/** Uploads the frame then inserts the row; removes the file again if the insert fails. */
export async function createTemplate(
  name: string,
  slots: TemplateSlot[],
  png: Buffer,
  size: { width: number; height: number },
  scope: DataScope,
): Promise<TemplateResult> {
  try {
    const supabase = createSupabaseAdminClient();
    const framePath = `${randomUUID()}.png`;

    const { error: uploadError } = await supabase.storage
      .from(TEMPLATES_BUCKET)
      .upload(framePath, png, { contentType: "image/png", cacheControl: "31536000", upsert: false });
    if (uploadError) {
      console.error("Template frame upload failed:", uploadError.message);
      return { ok: false, status: 502, error: "Frame belum dapat disimpan." };
    }

    const { data, error: insertError } = await supabase
      .from("templates")
      .insert({
        name,
        frame_path: framePath,
        width: size.width,
        height: size.height,
        slots,
        owner_id: ownerForNewRow(scope),
      })
      .select(COLUMNS)
      .single();

    if (insertError || !data) {
      console.error("Template insert failed:", insertError?.message ?? "no row");
      const { error: cleanupError } = await supabase.storage.from(TEMPLATES_BUCKET).remove([framePath]);
      if (cleanupError) console.error("Orphaned frame cleanup failed:", cleanupError.message);
      return { ok: false, status: 502, error: "Template belum dapat disimpan." };
    }

    return { ok: true, template: toTemplate(supabase, data as TemplateRow) };
  } catch (error) {
    console.error("Template create failed:", error instanceof Error ? error.message : "Unknown error");
    return UNAVAILABLE;
  }
}

export async function updateTemplate(
  id: string,
  changes: { name?: string; slots?: TemplateSlot[] },
  scope: DataScope,
): Promise<TemplateResult> {
  if (id === BUILTIN_TEMPLATE.id) return BUILTIN_LOCKED;
  if (!UUID_PATTERN.test(id)) return NOT_FOUND;

  try {
    const supabase = createSupabaseAdminClient();
    const { data, error } = await withScope(supabase.from("templates").update(changes).eq("id", id), scope)
      .select(COLUMNS)
      .maybeSingle();
    if (error) {
      console.error("Template update failed:", error.message);
      return { ok: false, status: 502, error: "Template belum dapat disimpan." };
    }
    if (!data) return NOT_FOUND;
    return { ok: true, template: toTemplate(supabase, data as TemplateRow) };
  } catch (error) {
    console.error("Template update failed:", error instanceof Error ? error.message : "Unknown error");
    return UNAVAILABLE;
  }
}

/** Deletes the row first (kiosks stop seeing it), then the frame file (best effort). Refused while an event uses it. */
export async function deleteTemplate(id: string, scope: DataScope): Promise<TemplateResult> {
  if (id === BUILTIN_TEMPLATE.id) return BUILTIN_LOCKED;
  if (!UUID_PATTERN.test(id)) return NOT_FOUND;

  try {
    // Ownership first, so another admin's template answers 404 rather than "in use".
    if (!(await isTemplateVisible(id, scope))) return NOT_FOUND;
    if (await isTemplateInUse(id)) {
      return { ok: false, status: 409, error: "Template masih dipakai event. Ganti template event itu dulu." };
    }
    const supabase = createSupabaseAdminClient();
    const { data, error } = await supabase
      .from("templates")
      .delete()
      .eq("id", id)
      .select("frame_path")
      .maybeSingle();
    if (error) {
      console.error("Template delete failed:", error.message);
      return { ok: false, status: 502, error: "Template belum dapat dihapus." };
    }
    if (!data) return NOT_FOUND;

    const { error: removeError } = await supabase.storage.from(TEMPLATES_BUCKET).remove([data.frame_path]);
    if (removeError) console.error("Template frame removal failed:", removeError.message);
    return { ok: true };
  } catch (error) {
    console.error("Template delete failed:", error instanceof Error ? error.message : "Unknown error");
    return UNAVAILABLE;
  }
}
