"use client";

import { useEffect, useState } from "react";
import type { GalleryPage, GalleryPhoto } from "@/lib/events/model";
import { makeZip } from "./zip";

const MAX_DELETE = 100;

async function errorFrom(response: Response) {
  const body: { error?: string } = await response.json().catch(() => ({}));
  return body.error || "Permintaan gagal.";
}

async function loadPage(eventId: string, before: string | null): Promise<GalleryPage> {
  const query = before ? `?before=${encodeURIComponent(before)}` : "";
  const response = await fetch(`/api/events/${eventId}/photos${query}`, { cache: "no-store" });
  if (!response.ok) throw new Error(await errorFrom(response));
  return response.json();
}

/** /master: the event's photos with checkboxes; selected ones can be deleted permanently. */
export default function EventPhotos({ eventId, onDeleted }: { eventId: string; onDeleted: () => void }) {
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [state, setState] = useState<"loading" | "ready" | "busy">("loading");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setState("loading");
      setSelected(new Set());
      setMessage("");
      setError("");
    });
    loadPage(eventId, null)
      .then((page) => {
        if (cancelled) return;
        setPhotos(page.photos);
        setCursor(page.nextCursor);
        setState("ready");
      })
      .catch((reason: Error) => {
        if (cancelled) return;
        setError(reason.message);
        setState("ready");
      });
    return () => {
      cancelled = true;
    };
  }, [eventId]);

  async function loadMore() {
    if (!cursor) return;
    setState("busy");
    try {
      const page = await loadPage(eventId, cursor);
      setPhotos((current) => [...current, ...page.photos]);
      setCursor(page.nextCursor);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Foto tidak dapat dimuat.");
    } finally {
      setState("ready");
    }
  }

  function toggle(slug: string) {
    setMessage("");
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  }

  async function downloadAll() {
    if (state !== "ready") return;
    setState("busy");
    setError("");
    setMessage("Mengumpulkan daftar foto…");
    try {
      const all: GalleryPage["photos"] = [];
      let first: GalleryPage | null = null;
      let before: string | null = null;
      do {
        const page = await loadPage(eventId, before);
        first ??= page;
        all.push(...page.photos);
        before = page.nextCursor;
      } while (before);
      if (all.length === 0) throw new Error("Belum ada foto untuk diunduh.");

      const files: { name: string; data: Uint8Array<ArrayBuffer> }[] = new Array(all.length);
      let done = 0;
      let next = 0;
      const worker = async () => {
        while (next < all.length) {
          const index = next++;
          const photo = all[index];
          const response = await fetch(`/api/photos/${photo.slug}/download`, { cache: "no-store" });
          if (!response.ok) throw new Error(`Foto ke-${index + 1} gagal diunduh.`);
          const blob = await response.blob();
          const extension = blob.type === "image/png" ? "png" : "jpg";
          const stamp = photo.createdAt.replace(/[:.]/g, "-").slice(0, 19);
          files[index] = { name: `${String(index + 1).padStart(3, "0")}_${stamp}.${extension}`, data: new Uint8Array(await blob.arrayBuffer()) };
          setMessage(`Mengunduh foto ${++done}/${all.length}…`);
        }
      };
      await Promise.all(Array.from({ length: 4 }, worker));

      const url = URL.createObjectURL(makeZip(files));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${(first?.eventName || "event").replace(/[^\w-]+/g, "-")}-foto.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setMessage(`${all.length} foto diunduh sebagai ZIP.`);
    } catch (reason) {
      setMessage("");
      setError(reason instanceof Error ? reason.message : "Foto belum dapat diunduh.");
    } finally {
      setState("ready");
    }
  }

  const allSelected = photos.length > 0 && photos.every((photo) => selected.has(photo.slug));

  async function removeSelected() {
    const slugs = [...selected];
    if (slugs.length === 0 || state !== "ready") return;
    if (slugs.length > MAX_DELETE) return setError(`Maksimal ${MAX_DELETE} foto sekali hapus.`);
    if (!window.confirm(`Hapus ${slugs.length} foto secara permanen? Foto hilang dari galeri dan link QR-nya tidak bisa dibuka lagi.`)) {
      return;
    }

    setState("busy");
    setError("");
    try {
      const response = await fetch(`/api/events/${eventId}/photos`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slugs }),
      });
      if (!response.ok) throw new Error(await errorFrom(response));
      const { deleted }: { deleted: number } = await response.json();
      setPhotos((current) => current.filter((photo) => !selected.has(photo.slug)));
      setSelected(new Set());
      setMessage(`${deleted} foto dihapus.`);
      onDeleted();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Foto belum dapat dihapus.");
    } finally {
      setState("ready");
    }
  }

  return (
    <div className="event-photos">
      <div className="event-photos-bar">
        <p className="section-kicker">FOTO EVENT</p>
        {photos.length > 0 && (
          <>
            <label className="master-check">
              <input
                type="checkbox"
                checked={allSelected}
                disabled={state !== "ready"}
                onChange={() => setSelected(allSelected ? new Set() : new Set(photos.map((photo) => photo.slug)))}
              />
              Pilih semua yang tampil
            </label>
            <button
              className="button-secondary master-delete"
              type="button"
              disabled={selected.size === 0 || state !== "ready"}
              onClick={removeSelected}
            >
              {state === "busy" ? "Memproses…" : `Hapus terpilih (${selected.size})`}
            </button>
            <button className="button-secondary" type="button" disabled={state !== "ready"} onClick={downloadAll}>
              Unduh semua (ZIP)
            </button>
          </>
        )}
      </div>

      {state === "loading" && <p className="camera-help">Memuat foto…</p>}
      {state !== "loading" && photos.length === 0 && !error && <p className="camera-help">Belum ada foto di event ini.</p>}

      <ul className="gallery-grid event-photos-grid">
        {photos.map((photo) => (
          <li key={photo.slug}>
            <label className={`event-photo${selected.has(photo.slug) ? " is-selected" : ""}`}>
              <input
                type="checkbox"
                checked={selected.has(photo.slug)}
                disabled={state !== "ready"}
                onChange={() => toggle(photo.slug)}
                aria-label={`Pilih foto ${new Date(photo.createdAt).toLocaleString("id-ID")}`}
              />
              {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed Storage URL */}
              <img src={photo.thumbUrl} alt="" loading="lazy" />
              <span className="event-photo-time">
                {new Date(photo.createdAt).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })}
              </span>
            </label>
          </li>
        ))}
      </ul>

      {cursor && (
        <div className="gallery-more">
          <button className="button-secondary" type="button" onClick={loadMore} disabled={state !== "ready"}>
            Muat foto lainnya
          </button>
        </div>
      )}
      {message && <p className="camera-help master-note" role="status">{message}</p>}
      {error && <p className="camera-error" role="alert">{error}</p>}
    </div>
  );
}
