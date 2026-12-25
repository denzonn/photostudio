import { EVENT_STORAGE_KEY } from "@/lib/client/storage-keys";
import { fetchTemplates } from "@/lib/templates/client";
import type { PhotoTemplate } from "@/lib/templates/model";
import type { KioskEvent } from "./model";

/** Browser-side: the kiosk owner's events plus all templates, so callers can resolve each event's template. */
export async function fetchEventsWithTemplates(): Promise<{ events: KioskEvent[]; templates: PhotoTemplate[] }> {
  const [response, templates] = await Promise.all([fetch("/api/events?for=kiosk", { cache: "no-store" }), fetchTemplates(true)]);
  if (!response.ok) throw new Error("Daftar event tidak dapat dimuat.");
  const body: { events?: KioskEvent[] } = await response.json();
  return { events: body.events ?? [], templates };
}

/** Event chosen in /setup on this kiosk device, or "" when none was chosen yet. */
export function getSelectedEventId() {
  return window.localStorage.getItem(EVENT_STORAGE_KEY) ?? "";
}
