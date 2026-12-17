"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CAMERA_STORAGE_KEY, MIRROR_STORAGE_KEY } from "@/lib/client/storage-keys";
import { openDisplayChannel, type DisplayMessage, type DisplayState } from "./channel";

/**
 * Guest monitor: full-screen live camera, countdown, flash and the finished collage with its QR.
 * It opens the locked camera itself and follows /capture over a BroadcastChannel; no controls.
 */
export default function GuestDisplay() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<DisplayState | null>(null);
  const [cameraError, setCameraError] = useState("");
  const [mirror, setMirror] = useState(true);
  const [flashKey, setFlashKey] = useState(0);
  const lastCountRef = useRef(0);

  // Follow the operator screen.
  useEffect(() => {
    const channel = openDisplayChannel();
    if (!channel) return;
    channel.onmessage = (message: MessageEvent<DisplayMessage>) => {
      if (message.data.type === "state") setState(message.data.state);
      if (message.data.type === "closed") setState(null);
    };
    channel.postMessage({ type: "hello" } satisfies DisplayMessage);
    return () => channel.close();
  }, []);

  // Flash whenever a new photo lands.
  useEffect(() => {
    const count = state?.photos.filter(Boolean).length ?? 0;
    if (count > lastCountRef.current) setFlashKey((key) => key + 1);
    lastCountRef.current = count;
  }, [state?.photos]);

  // Own camera stream (same device as the operator screen; same browser, so same localStorage).
  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    const video = videoRef.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMirror(window.localStorage.getItem(MIRROR_STORAGE_KEY) !== "false");
    const deviceId = window.localStorage.getItem(CAMERA_STORAGE_KEY);
    if (!deviceId || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("Kamera belum dipilih. Pilih kamera di /setup pada browser ini.");
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then(async (opened) => {
        if (cancelled) return opened.getTracks().forEach((track) => track.stop());
        stream = opened;
        if (video) {
          video.srcObject = opened;
          await video.play().catch(() => undefined);
        }
      })
      .catch(() => !cancelled && setCameraError("Kamera tidak dapat dibuka di layar tamu."));
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const isMirrored = state?.mirror ?? mirror;
  const photos = state?.photos ?? [];
  const review = state?.stage === "review";

  return (
    <main
      className="guest-display"
      onClick={() => !document.fullscreenElement && document.documentElement.requestFullscreen?.().catch(() => undefined)}
    >
      <video
        ref={videoRef}
        className={`guest-video${isMirrored ? " is-mirrored" : ""}${review ? " is-hidden" : ""}`}
        autoPlay
        muted
        playsInline
      />

      {!review && cameraError && <p className="guest-message">{cameraError}</p>}
      {!state && !cameraError && <p className="guest-banner">Selamat datang! Silakan masuk frame 📸</p>}

      {!review && state && (
        <>
          {state.countdown !== null && (
            <div className="guest-countdown" key={state.countdown}>
              {state.countdown === 0 ? "Senyum!" : state.countdown}
            </div>
          )}
          <p className="guest-banner">
            Foto {Math.min(state.currentShot + 1, photos.length)} dari {photos.length}
          </p>
          <div className="guest-shots">
            {photos.map((photo, index) => (
              <span
                key={index}
                className={`guest-shot${index === state.currentShot ? " is-current" : ""}`}
                style={photo ? { backgroundImage: `url("${photo}")` } : undefined}
              />
            ))}
          </div>
        </>
      )}

      {review && state && (
        <section className="guest-review">
          <div className="guest-collage" style={{ aspectRatio: `${state.template.width} / ${state.template.height}` }}>
            {photos.map((photo, index) => (
              <div
                key={index}
                className="capture-frame-slot"
                style={{ ...slotStyle(state.template.slots[index]), ...(photo ? { backgroundImage: `url("${photo}")` } : {}) }}
              />
            ))}
            {/* eslint-disable-next-line @next/next/no-img-element -- frames may come from Supabase Storage */}
            <img src={state.template.frameUrl} alt="" />
          </div>
          <div className="guest-qr">
            {state.qrDataUrl ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
                <img src={state.qrDataUrl} alt="Kode QR untuk mengunduh foto" />
                <p>Scan untuk mengunduh foto Anda</p>
              </>
            ) : (
              <p>{state.uploadStatus === "error" ? "Foto sedang disiapkan operator…" : "Menyiapkan kode QR…"}</p>
            )}
          </div>
        </section>
      )}

      {flashKey > 0 && <div className="guest-flash" key={flashKey} />}
    </main>
  );
}

function slotStyle(slot: DisplayState["template"]["slots"][number] | undefined): CSSProperties {
  if (!slot) return { display: "none" };
  return {
    left: `${slot.cx * 100}%`,
    top: `${slot.cy * 100}%`,
    width: `${slot.w * 100}%`,
    height: `${slot.h * 100}%`,
    transform: `translate(-50%, -50%) rotate(${slot.rotation}deg)`,
  };
}
