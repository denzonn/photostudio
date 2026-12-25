import { NextResponse } from "next/server";
import { adminScope, getAdminSession, requireAdmin, sessionUnavailable, type AdminSession } from "@/lib/auth/session";
import { deleteEventPhotos, getGalleryPage } from "@/lib/events/store";
import { jsonError } from "@/lib/http/responses";

type Context = { params: Promise<{ id: string }> };
const NO_STORE = { "Cache-Control": "no-store" };

/**
 * GET /api/events/[id]/photos?before=<nextCursor> (admin): same pages as the public gallery, by event id.
 * No same-origin check: browsers omit `Origin` on same-origin GETs (the cookie is SameSite=strict).
 */
export async function GET(request: Request, context: Context) {
  let session: AdminSession | null;
  try {
    session = await getAdminSession(request);
  } catch (error) {
    return sessionUnavailable(error);
  }
  if (!session) return jsonError("Sesi admin berakhir. Masukkan PIN lagi.", 401);
  const before = new URL(request.url).searchParams.get("before");
  const result = await getGalleryPage({ eventId: (await context.params).id, scope: adminScope(session) }, before);
  if (!result.ok) return jsonError(result.error, result.status, NO_STORE);
  return NextResponse.json(result.page, { headers: NO_STORE });
}

/** DELETE /api/events/[id]/photos (admin): JSON `{ slugs: string[] }`, 1–100 photos, permanent. */
export async function DELETE(request: Request, context: Context) {
  const auth = await requireAdmin(request);
  if (auth.denied) return auth.denied;

  let slugs: unknown;
  try {
    slugs = ((await request.json()) as { slugs?: unknown })?.slugs;
  } catch {
    return jsonError("Permintaan tidak valid.", 400);
  }
  if (!Array.isArray(slugs) || !slugs.every((slug) => typeof slug === "string")) {
    return jsonError("Daftar foto tidak valid.", 400);
  }

  const result = await deleteEventPhotos((await context.params).id, slugs, adminScope(auth.session));
  if (!result.ok) return jsonError(result.error, result.status);
  return NextResponse.json({ deleted: result.deleted });
}
