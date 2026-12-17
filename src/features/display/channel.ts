import type { PhotoTemplate } from "@/lib/templates/model";

/**
 * Operator screen (/capture) -> guest monitor (/display), same browser on the same laptop.
 * BroadcastChannel never leaves the machine, so there is no network delay and nothing to secure.
 */
export const DISPLAY_CHANNEL = "photobooth-display";

export interface DisplayState {
  stage: "capture" | "review";
  template: Pick<PhotoTemplate, "frameUrl" | "width" | "height" | "slots">;
  photos: (string | null)[];
  currentShot: number;
  /** 3, 2, 1, 0 ("Siap!"), or null when not counting. */
  countdown: number | null;
  mirror: boolean;
  /** QR for the guest to scan, once the collage is online. */
  qrDataUrl: string;
  uploadStatus: "idle" | "uploading" | "ready" | "error";
}

export type DisplayMessage =
  | { type: "state"; state: DisplayState }
  | { type: "closed" } // operator left /capture
  | { type: "hello" }; // a display opened and wants the current state

export function openDisplayChannel(): BroadcastChannel | null {
  return typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(DISPLAY_CHANNEL);
}
