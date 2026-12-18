import type { PhotoTemplate } from "@/lib/templates/model";

/**
 * Operator (/capture) -> guest monitor (/display), on the same or another device, paired by the
 * kiosk PIN. Video and these messages travel over WebRTC (device to device); /api/display only
 * relays the handshake.
 */
export interface DisplayState {
  stage: "capture" | "review";
  template: Pick<PhotoTemplate, "frameUrl" | "width" | "height" | "slots">;
  currentShot: number;
  /** 3, 2, 1, 0 ("Senyum!"), or null when not counting. */
  countdown: number | null;
  mirror: boolean;
  /** QR for the guest to scan, once the collage is online. */
  qrDataUrl: string;
  uploadStatus: "idle" | "uploading" | "ready" | "error";
}

/** Photos go separately and downscaled: a data channel message must stay well under ~256 KB. */
export type DisplayMessage =
  | { type: "state"; state: DisplayState; slotCount: number }
  | { type: "photo"; index: number; dataUrl: string | null };

export const ICE_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];

/** Waits until all ICE candidates are in the local description (one handshake round, no trickle). */
export function iceGathered(pc: RTCPeerConnection, timeoutMs = 3000) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = () => {
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => pc.iceGatheringState === "complete" && done();
    pc.addEventListener("icegatheringstatechange", check);
    window.setTimeout(done, timeoutMs);
  });
}
