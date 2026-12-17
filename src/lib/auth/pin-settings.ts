import "server-only";

import { randomBytes, scryptSync } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Effective PIN configuration: values saved from /master override the .env defaults. */
export interface PinConfig {
  kioskAuthEnabled: boolean;
  kioskPinHash: string | null;
  adminPinHash: string | null;
  /** Where the admin PIN comes from, shown in /master. */
  adminPinSource: "master" | "env" | "none";
}

type SettingKey = "kiosk_pin_hash" | "kiosk_auth_enabled" | "admin_pin_hash";

export const PIN_PATTERN = /^\d{4,12}$/;
const CACHE_MS = 10_000;

let cached: { at: number; config: PinConfig } | null = null;

function fromEnvAnd(saved: Partial<Record<SettingKey, string>>): PinConfig {
  const adminPinHash = saved.admin_pin_hash || process.env.ADMIN_PIN_HASH || null;
  return {
    kioskAuthEnabled: (saved.kiosk_auth_enabled ?? process.env.KIOSK_AUTH_ENABLED) === "true",
    kioskPinHash: saved.kiosk_pin_hash || process.env.KIOSK_PIN_HASH || null,
    adminPinHash,
    adminPinSource: saved.admin_pin_hash ? "master" : adminPinHash ? "env" : "none",
  };
}

/**
 * Cached for 10s per server instance. If the DB cannot be read, the last known config is kept
 * (falling back to .env only when nothing was ever loaded).
 */
export async function getPinConfig(): Promise<PinConfig> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.config;
  try {
    const supabase = createSupabaseAdminClient();
    const { data, error } = await supabase.from("settings").select("key,value");
    if (error) throw new Error(error.message);
    const saved = Object.fromEntries((data ?? []).map((row) => [row.key, row.value]));
    cached = { at: Date.now(), config: fromEnvAnd(saved) };
  } catch (error) {
    console.error("PIN settings lookup failed:", error instanceof Error ? error.message : "Unknown error");
    if (!cached) return fromEnvAnd({});
  }
  return cached.config;
}

/** Same format as scripts/hash-pin.mjs: `<saltHex>:<scrypt(pin, salt, 32) hex>`. */
export function hashPin(pin: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${scryptSync(pin, salt, 32).toString("hex")}`;
}

export async function savePinSettings(values: Partial<Record<SettingKey, string>>) {
  const rows = Object.entries(values).map(([key, value]) => ({
    key,
    value,
    updated_at: new Date().toISOString(),
  }));
  if (rows.length === 0) return;
  const supabase = createSupabaseAdminClient();
  const { error } = await supabase.from("settings").upsert(rows);
  if (error) throw new Error(error.message);
  cached = null;
}
