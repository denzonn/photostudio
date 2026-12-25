import { NextResponse } from "next/server";
import { getGalleryPage } from "@/lib/events/store";
import { jsonError } from "@/lib/http/responses";

/** GET /api/gallery/[code]?before=<nextCursor>: one page of an event's photos (public; the code is the secret). */
export async function GET(request: Request, context: { params: Promise<{ code: string }> }) {
  const { code } = await context.params;
  const before = new URL(request.url).searchParams.get("before");
  const result = await getGalleryPage({ galleryCode: code }, before);
  if (!result.ok) return jsonError(result.error, result.status, { "Cache-Control": "no-store" });
  return NextResponse.json(result.page, {
    headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
