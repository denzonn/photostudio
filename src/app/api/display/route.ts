import { NextResponse, connection } from "next/server";
import { getKioskOwner } from "@/lib/auth/session";
import { getAnswer, listOffers, MAX_SDP, ownerKey, postAnswer, postOffer } from "@/lib/display/signals";
import { UUID_PATTERN } from "@/lib/events/model";
import { jsonError } from "@/lib/http/responses";
import { isSameOrigin } from "@/lib/http/same-origin";

const NO_STORE = { "Cache-Control": "no-store" };
const SESSION_ENDED = "Sesi kiosk berakhir. Masukkan PIN lagi.";

/**
 * WebRTC handshake between a guest monitor (/display) and the operator (/capture) of the same
 * kiosk owner (the kiosk PIN). Only SDP passes through here; video flows device to device.
 *
 * GET ?id=<offer id>  (display) -> { answer: string | null }
 * GET                 (capture) -> { offers: { id, offer }[] }  displays waiting to connect
 * POST { offer }      (display) -> { id }
 * PUT  { id, answer } (capture)
 */
export async function GET(request: Request) {
  await connection();
  const id = new URL(request.url).searchParams.get("id");
  try {
    const kiosk = await getKioskOwner(request);
    if (!kiosk) return jsonError(SESSION_ENDED, 401, NO_STORE);
    const owner = ownerKey(kiosk.ownerId);
    if (id !== null) {
      if (!UUID_PATTERN.test(id)) return jsonError("Permintaan tidak valid.", 400, NO_STORE);
      return NextResponse.json({ answer: await getAnswer(owner, id) }, { headers: NO_STORE });
    }
    return NextResponse.json({ offers: await listOffers(owner) }, { headers: NO_STORE });
  } catch (error) {
    console.error("Display signal read failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError("Layar tamu sedang tidak tersedia.", 503, NO_STORE);
  }
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const isSdp = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= MAX_SDP;

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError("Permintaan tidak diizinkan.", 403);
  try {
    const kiosk = await getKioskOwner(request);
    if (!kiosk) return jsonError(SESSION_ENDED, 401);
    const body = await readBody(request);
    if (!body || !isSdp(body.offer)) return jsonError("Permintaan tidak valid.", 400);
    return NextResponse.json({ id: await postOffer(ownerKey(kiosk.ownerId), body.offer) }, { status: 201 });
  } catch (error) {
    console.error("Display offer failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError("Layar tamu sedang tidak tersedia.", 503);
  }
}

export async function PUT(request: Request) {
  if (!isSameOrigin(request)) return jsonError("Permintaan tidak diizinkan.", 403);
  try {
    const kiosk = await getKioskOwner(request);
    if (!kiosk) return jsonError(SESSION_ENDED, 401);
    const body = await readBody(request);
    if (!body || typeof body.id !== "string" || !UUID_PATTERN.test(body.id) || !isSdp(body.answer)) {
      return jsonError("Permintaan tidak valid.", 400);
    }
    const ok = await postAnswer(ownerKey(kiosk.ownerId), body.id, body.answer);
    return ok ? NextResponse.json({ ok: true }) : jsonError("Layar tamu tidak ditemukan.", 404);
  } catch (error) {
    console.error("Display answer failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError("Layar tamu sedang tidak tersedia.", 503);
  }
}
