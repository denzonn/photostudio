import "server-only";

import { scryptSync } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Photobooth admin accounts. A PIN alone identifies its owner, so PINs are stored as a
 * deterministic hash (`pin_lookup` / `kiosk_pin_lookup`) with a unique index: one query finds the
 * owner and the database itself rejects duplicates.
 */
export interface AdminAccount {
  id: string;
  name: string;
  isActive: boolean;
  kioskPinSet: boolean;
  eventCount: number;
}

interface AdminRow {
  id: string;
  name: string;
  is_active: boolean;
  pin_lookup: string;
  kiosk_pin_lookup: string | null;
  events?: { count: number }[];
}

export type PinScope = "admin" | "kiosk";

/** New PINs: 6–12 digits (existing shorter PINs keep working until changed). */
export const NEW_PIN_PATTERN = /^\d{6,12}$/;
export const MAX_ADMIN_NAME = 60;
export const ADMIN_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseAdminName(value: unknown) {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name.length >= 1 && name.length <= MAX_ADMIN_NAME ? name : null;
}

export function pinLookup(pin: string, scope: PinScope) {
  return scryptSync(pin, `photobooth:${scope}`, 32).toString("hex");
}

const lookupColumn = (scope: PinScope) => (scope === "admin" ? "pin_lookup" : "kiosk_pin_lookup");

/** Active account whose admin (or kiosk) PIN this is, or null. */
export async function findAccountByPin(pin: string, scope: PinScope) {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("admins")
    .select("id,name,pin_lookup,kiosk_pin_lookup")
    .eq(lookupColumn(scope), pinLookup(pin, scope))
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as Pick<AdminRow, "id" | "name" | "pin_lookup" | "kiosk_pin_lookup"> | null;
}

/** Active account by id (session checks), or null. */
export async function getActiveAccount(id: string) {
  if (!ADMIN_UUID_PATTERN.test(id)) return null;
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("admins")
    .select("id,name,pin_lookup,kiosk_pin_lookup")
    .eq("id", id)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as Pick<AdminRow, "id" | "name" | "pin_lookup" | "kiosk_pin_lookup"> | null;
}

/** True when some account other than `exceptId` already uses this PIN in this scope. */
export async function isAccountPinTaken(pin: string, scope: PinScope, exceptId?: string) {
  const supabase = createSupabaseAdminClient();
  let query = supabase.from("admins").select("id").eq(lookupColumn(scope), pinLookup(pin, scope));
  if (exceptId) query = query.neq("id", exceptId);
  const { data, error } = await query.limit(1);
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

export async function listAccounts(): Promise<AdminAccount[]> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("admins")
    .select("id,name,is_active,pin_lookup,kiosk_pin_lookup,events(count)")
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data as AdminRow[]).map((row) => ({
    id: row.id,
    name: row.name,
    isActive: row.is_active,
    kioskPinSet: Boolean(row.kiosk_pin_lookup),
    eventCount: row.events?.[0]?.count ?? 0,
  }));
}

/** Postgres unique_violation: the PIN is taken (lost a race with another save). */
const isDuplicate = (error: { code?: string } | null) => error?.code === "23505";

export type AccountWrite = { ok: true } | { ok: false; reason: "duplicate" | "not_found" };

export async function insertAccount(name: string, pin: string): Promise<AccountWrite> {
  const supabase = createSupabaseAdminClient();
  const { error } = await supabase.from("admins").insert({ name, pin_lookup: pinLookup(pin, "admin") });
  if (isDuplicate(error)) return { ok: false, reason: "duplicate" };
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function updateAccount(
  id: string,
  changes: { name?: string; pin?: string; kioskPin?: string; isActive?: boolean },
): Promise<AccountWrite> {
  if (!ADMIN_UUID_PATTERN.test(id)) return { ok: false, reason: "not_found" };
  const row: Record<string, unknown> = {};
  if (changes.name !== undefined) row.name = changes.name;
  if (changes.pin !== undefined) row.pin_lookup = pinLookup(changes.pin, "admin");
  if (changes.kioskPin !== undefined) row.kiosk_pin_lookup = pinLookup(changes.kioskPin, "kiosk");
  if (changes.isActive !== undefined) row.is_active = changes.isActive;

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase.from("admins").update(row).eq("id", id).select("id").maybeSingle();
  if (isDuplicate(error)) return { ok: false, reason: "duplicate" };
  if (error) throw new Error(error.message);
  return data ? { ok: true } : { ok: false, reason: "not_found" };
}
