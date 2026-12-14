import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http/responses";
import { DOWNLOAD_URL_SECONDS } from "@/lib/photos/constants";
import { ACCESS_HTTP_STATUS, ACCESS_MESSAGES, getPhotoAccess } from "@/lib/photos/access";

/** GET /api/photos/[slug]/download: 302 to a short-lived signed URL that forces a file download. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const access = await getPhotoAccess(slug, { seconds: DOWNLOAD_URL_SECONDS, forceDownload: true });

  if (access.status !== "ok") {
    return jsonError(ACCESS_MESSAGES[access.status], ACCESS_HTTP_STATUS[access.status]);
  }

  return NextResponse.redirect(access.url, {
    status: 302,
    headers: { "Cache-Control": "no-store" },
  });
}
