import { NextResponse } from "next/server";

/** Standard JSON error body used by every API route: `{ "error": "<message>" }`. */
export function jsonError(message: string, status: number, headers?: HeadersInit) {
  return NextResponse.json({ error: message }, { status, headers });
}
