"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ICE_SERVERS, iceGathered, type DisplayMessage, type DisplayState } from "./channel";

const ANSWER_POLL_MS = 1000;
const ANSWER_WAIT_MS = 45_000;
const RETRY_MS = 2000;

type LinkStatus = "connecting" | "waiting" | "live";

/**
 * Guest monitor: full-screen live camera, countdown, flash and the finished collage with its QR,
 * received over WebRTC from the /capture of the same kiosk PIN (this or another device). No controls.
 */
export default function GuestDisplay() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<DisplayState | null>(null);
  const [photos, setPhotos] = useState<(string | null)[]>([]);
  const [status, setStatus] = useState<LinkStatus>("connecting");
  const [flashKey, setFlashKey] = useState(0);
  const lastPhotosRef = useRef<(string | null)[]>([]);

  // Connect, and reconnect whenever the link drops (operator reloaded, Wi-Fi hiccup, ...).
  useEffect(() => {
    let stopped = false;
    let pc: RTCPeerConnection | null = null;
    let retryTimer = 0;

    const retry = () => {
      if (stopped) return;
      pc?.close();
      pc = null;
      window.clearTimeout(retryTimer);
      retryTimer = window.setTimeout(() => void connect(), RETRY_MS);
    };

    async function connect() {
      if (stopped) return;
      setStatus((current) => (current === "live" ? "connecting" : current));
      const peer = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pc = peer;
      peer.addTransceiver("video", { direction: "recvonly" });
      const channel = peer.createDataChannel("state");
      channel.onmessage = (event: MessageEvent<string>) => {
        const message = JSON.parse(event.data) as DisplayMessage;
        if (message.type === "state") {
          setState(message.state);
          setPhotos((current) => Array.from({ length: message.slotCount }, (_, index) => current[index] ?? null));
        } else {
          setPhotos((current) => current.map((photo, index) => (index === message.index ? message.dataUrl : photo)));
        }
      };
      peer.ontrack = (event) => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        void video.play().catch(() => undefined);
      };
      peer.onconnectionstatechange = () => {
        if (peer !== pc) return;
        if (peer.connectionState === "connected") setStatus("live");
        if (["failed", "closed", "disconnected"].includes(peer.connectionState)) {
          setStatus("connecting");
          retry();
        }
      };

      try {
        await peer.setLocalDescription(await peer.createOffer());
        await iceGathered(peer);
        const posted = await fetch("/api/display", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ offer: peer.localDescription?.sdp }),
        });
        if (posted.status === 401) return window.location.reload(); // kiosk session ended: PIN again
        if (!posted.ok) throw new Error("offer rejected");
        const { id } = (await posted.json()) as { id: string };

        const deadline = Date.now() + ANSWER_WAIT_MS;
        while (!stopped && peer === pc && Date.now() < deadline) {
          const response = await fetch(`/api/display?id=${id}`, { cache: "no-store" });
          const body: { answer?: string | null } = response.ok ? await response.json() : {};
          if (body.answer) {
            await peer.setRemoteDescription({ type: "answer", sdp: body.answer });
            return;
          }
          await new Promise((resolve) => window.setTimeout(resolve, ANSWER_POLL_MS));
        }
        // Nobody answered: /capture of this team is not open (yet). Offer again.
        if (!stopped && peer === pc) {
          setStatus("waiting");
          retry();
        }
      } catch {
        if (peer === pc) {
          setStatus("waiting");
          retry();
        }
      }
    }

    void connect();
    return () => {
      stopped = true;
      window.clearTimeout(retryTimer);
      pc?.close();
    };
  }, []);

  // Flash whenever a new photo lands.
  useEffect(() => {
    const last = lastPhotosRef.current;
    if (photos.some((photo, index) => photo && photo !== last[index])) setFlashKey((key) => key + 1);
    lastPhotosRef.current = photos;
  }, [photos]);

  const review = state?.stage === "review";

  return (
    <main
      className="guest-display"
      onClick={() => !document.fullscreenElement && document.documentElement.requestFullscreen?.().catch(() => undefined)}
    >
      <video
        ref={videoRef}
        className={`guest-video${state?.mirror === false ? "" : " is-mirrored"}${review || status !== "live" ? " is-hidden" : ""}`}
        autoPlay
        muted
        playsInline
      />

      {status !== "live" && (
        <p className="guest-message">
          {status === "waiting"
            ? "Menunggu sesi foto dibuka… (buka /capture dengan PIN kiosk yang sama)"
            : "Menyambungkan ke kamera…"}
        </p>
      )}

      {status === "live" && !review && state && (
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

      {status === "live" && review && state && (
        <section className="guest-review">
          <div
            className="guest-collage"
            style={{
              aspectRatio: `${state.template.width} / ${state.template.height}`,
              width: `min(55vw, ${(90 * state.template.width) / state.template.height}vh)`,
            }}
          >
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
