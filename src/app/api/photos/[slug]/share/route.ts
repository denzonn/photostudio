import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http/responses";
import { VIEW_URL_SECONDS } from "@/lib/photos/constants";
import { ACCESS_HTTP_STATUS, ACCESS_MESSAGES, getPhotoAccess } from "@/lib/photos/access";

/**
 * GET /api/photos/[slug]/share: returns a short-lived signed URL as JSON.
 * Only used on localhost, where `/p/<slug>` is not reachable from a phone.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const access = await getPhotoAccess(slug, { seconds: VIEW_URL_SECONDS });

  if (access.status !== "ok") {
    return jsonError(ACCESS_MESSAGES[access.status], ACCESS_HTTP_STATUS[access.status]);
  }

  return NextResponse.json(
    {
      url: access.url,
      expiresAt: new Date(Date.now() + VIEW_URL_SECONDS * 1000).toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
