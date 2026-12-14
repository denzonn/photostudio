import "server-only";

import { createClient } from "@supabase/supabase-js";

const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);

export function createSupabaseAdminClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const target = process.env.SUPABASE_TARGET;

  if (!url || !serviceRoleKey) {
    throw new Error("Supabase server environment is not configured.");
  }

  const isLocalUrl = localHosts.has(new URL(url).hostname);

  if (target && target !== "local" && target !== "hosted") {
    throw new Error("SUPABASE_TARGET must be `local` or `hosted`.");
  }

  if (target === "local" && !isLocalUrl) {
    throw new Error("Local Supabase target requires a localhost URL.");
  }

  if (target === "hosted" && isLocalUrl) {
    throw new Error("Hosted Supabase target requires a hosted URL.");
  }

  if (process.env.NODE_ENV === "production" && isLocalUrl) {
    throw new Error("Production deployment cannot use a localhost Supabase URL.");
  }

  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}
