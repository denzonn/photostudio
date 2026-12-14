import { NextResponse } from "next/server";
import { VIEW_URL_SECONDS } from "@/lib/photos/constants";
import { ACCESS_HTTP_STATUS, ACCESS_MESSAGES, getPhotoAccess } from "@/lib/photos/access";

function messagePage(message: string, status: number) {
  const html = `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Foto</title><body style="font-family:system-ui;padding:2rem;text-align:center"><p>${message}</p></body></html>`;
  return new NextResponse(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/**
 * GET /p/[slug]: the permanent link encoded in the QR code.
 * Mints a fresh signed URL on every scan, so the QR never "expires" before `expires_at`.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const access = await getPhotoAccess(slug, { seconds: VIEW_URL_SECONDS });

  if (access.status !== "ok") {
    return messagePage(ACCESS_MESSAGES[access.status], ACCESS_HTTP_STATUS[access.status]);
  }

  return NextResponse.redirect(access.url, {
    status: 302,
    headers: { "Cache-Control": "no-store" },
  });
}
