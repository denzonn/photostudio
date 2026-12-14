import "server-only";

import { getEventId } from "@/lib/config/event";
import { PHOTOS_BUCKET } from "@/lib/photos/constants";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export interface HealthReport {
  httpStatus: 200 | 503;
  body: {
    status: "ok" | "unavailable" | "not_configured";
    database: "connected" | "unavailable";
    event: "active" | "unavailable";
    storage: "ready" | "unavailable";
  };
}

const CACHE_TTL_MS = 30_000;
let cached: { at: number; report: HealthReport } | null = null;

/** Verifies Supabase DB connectivity, active event row, and private photos bucket (30s cache). */
export async function checkSystemHealth(): Promise<HealthReport> {
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.report;
  }

  const report = await runHealthCheck();
  cached = { at: Date.now(), report };
  return report;
}

async function runHealthCheck(): Promise<HealthReport> {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const eventId = getEventId();

  if (!url || !serviceRoleKey || !eventId) {
    return {
      httpStatus: 503,
      body: {
        status: "not_configured",
        database: "unavailable",
        event: "unavailable",
        storage: "unavailable",
      },
    };
  }

  try {
    const supabase = createSupabaseAdminClient();
    const { data: event, error } = await supabase
      .from("events")
      .select("id,is_active")
      .eq("id", eventId)
      .maybeSingle();

    if (error) {
      console.error("Supabase health check failed:", error.message);
      return {
        httpStatus: 503,
        body: {
          status: "unavailable",
          database: "unavailable",
          event: "unavailable",
          storage: "unavailable",
        },
      };
    }

    if (!event?.is_active) {
      return {
        httpStatus: 503,
        body: {
          status: "unavailable",
          database: "connected",
          event: "unavailable",
          storage: "unavailable",
        },
      };
    }

    const { error: storageError } = await supabase.storage.getBucket(PHOTOS_BUCKET);
    if (storageError) {
      console.error("Supabase storage health check failed:", storageError.message);
      return {
        httpStatus: 503,
        body: {
          status: "unavailable",
          database: "connected",
          event: "active",
          storage: "unavailable",
        },
      };
    }

    return {
      httpStatus: 200,
      body: {
        status: "ok",
        database: "connected",
        event: "active",
        storage: "ready",
      },
    };
  } catch (error) {
    console.error(
      "Supabase health check failed:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return {
      httpStatus: 503,
      body: {
        status: "not_configured",
        database: "unavailable",
        event: "unavailable",
        storage: "unavailable",
      },
    };
  }
}
