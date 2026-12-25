"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { GalleryPage, GalleryPhoto } from "@/lib/events/model";

async function loadPage(code: string, before: string | null): Promise<GalleryPage> {
  const query = before ? `?before=${encodeURIComponent(before)}` : "";
  const response = await fetch(`/api/gallery/${encodeURIComponent(code)}${query}`, { cache: "no-store" })
    .catch(() => {
      throw new Error("Galeri tidak dapat dimuat. Periksa koneksi internet.");
    });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Galeri tidak dapat dimuat.");
  return body as GalleryPage;
}

/** Public event gallery: every photo of one event, newest first, opened by its secret link/QR. */
export default function EventGallery() {
  const { code } = useParams<{ code: string }>();
  const [eventName, setEventName] = useState("");
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "more" | "error">("loading");
  const [error, setError] = useState("");
  const [open, setOpen] = useState<GalleryPhoto | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadPage(code, null)
      .then((page) => {
        if (cancelled) return;
        setEventName(page.eventName);
        setPhotos(page.photos);
        setCursor(page.nextCursor);
        setState("ready");
      })
      .catch((reason: Error) => {
        if (cancelled) return;
        setError(reason.message);
        setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  async function loadMore() {
    if (!cursor || state === "more") return;
    setState("more");
    setError("");
    try {
      const page = await loadPage(code, cursor);
      setPhotos((current) => [...current, ...page.photos]);
      setCursor(page.nextCursor);
      setState("ready");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Galeri tidak dapat dimuat.");
      setState("ready");
    }
  }

  return (
    <main className="gallery-shell">
      <header className="gallery-header">
        <p className="section-kicker">GALERI FOTO</p>
        <h1 className="setup-title gallery-title">{eventName || (state === "error" ? "Galeri foto" : "Memuat galeri…")}</h1>
        {state !== "loading" && state !== "error" && (
          <p className="setup-intro">
            {photos.length === 0
              ? "Belum ada foto. Muat ulang halaman ini setelah sesi foto pertama."
              : "Ketuk foto untuk melihat dan mengunduhnya."}
          </p>
        )}
      </header>

      {state === "error" && <p className="camera-error" role="alert">{error}</p>}

      <ul className="gallery-grid">
        {photos.map((photo) => (
          <li key={photo.slug}>
            <button type="button" className="gallery-item" onClick={() => setOpen(photo)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed Storage URL */}
              <img
                src={photo.thumbUrl}
                alt="Foto acara"
                loading="lazy"
                onError={({ currentTarget: image }) => {
                  // Page open longer than the signed URL lives: /p/<slug> mints a fresh one (full-size collage).
                  const fresh = `/p/${photo.slug}`;
                  if (image.getAttribute("src") !== fresh) image.src = fresh;
                }}
              />
            </button>
          </li>
        ))}
      </ul>

      {cursor && (
        <div className="gallery-more">
          <button className="button-secondary" type="button" onClick={loadMore} disabled={state === "more"}>
            {state === "more" ? "Memuat…" : "Muat foto lainnya"}
          </button>
        </div>
      )}
      {error && state !== "error" && <p className="camera-error" role="alert">{error}</p>}

      {open && (
        <div className="gallery-viewer" role="dialog" aria-modal="true" aria-label="Foto" onClick={() => setOpen(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element -- /p/<slug> redirects to a signed URL */}
          <img src={`/p/${open.slug}`} alt="Foto acara" onClick={(event) => event.stopPropagation()} />
          <div className="gallery-viewer-actions" onClick={(event) => event.stopPropagation()}>
            <a className="button button-primary" href={`/api/photos/${open.slug}/download`}>Unduh foto</a>
            <button className="button-secondary gallery-close" type="button" onClick={() => setOpen(null)}>Tutup</button>
          </div>
        </div>
      )}
    </main>
  );
}
