const DAY_MS = 24 * 60 * 60 * 1000;
/** Not right at startup: short runs (smoke test, restarts during a deploy) must not delete anything. */
const FIRST_RUN_MS = 10 * 60 * 1000;

/**
 * Daily photo cleanup inside the server itself: Hostinger does not read the cron in `vercel.json`.
 * Vercel keeps using that cron. Running twice (several processes) is harmless.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production" || process.env.VERCEL) return;
  const { runPhotoCleanup } = await import("@/lib/photos/cleanup");

  const run = async () => {
    try {
      const { deleted, orphans } = await runPhotoCleanup();
      console.log(`Daily cleanup: ${deleted} expired photos, ${orphans} orphaned files removed.`);
    } catch (error) {
      console.error("Daily cleanup failed:", error instanceof Error ? error.message : "Unknown error");
    }
    setTimeout(run, DAY_MS).unref();
  };
  setTimeout(run, FIRST_RUN_MS).unref();
}
