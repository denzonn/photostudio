"use client";

import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { MAX_EVENT_NAME, type AdminEvent } from "@/lib/events/model";
import { fetchTemplates } from "@/lib/templates/client";
import { BUILTIN_TEMPLATE, type PhotoTemplate } from "@/lib/templates/model";
import EventPhotos from "./event-photos";

interface Draft {
  id?: string;
  name: string;
  templateId: string;
  retentionDays: number;
  isActive: boolean;
}

const NEW_EVENT: Draft = { name: "", templateId: BUILTIN_TEMPLATE.id, retentionDays: 7, isActive: true };

async function errorFrom(response: Response) {
  const body: { error?: string } = await response.json().catch(() => ({}));
  return body.error || "Permintaan gagal.";
}

/** /master section: create/edit events and show each event's gallery link + QR. */
export default function EventMaster() {
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [templates, setTemplates] = useState<PhotoTemplate[]>([BUILTIN_TEMPLATE]);
  const [draft, setDraft] = useState<Draft>(NEW_EVENT);
  const [qr, setQr] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [zipping, setZipping] = useState(false);
  /** The draft has unsaved edits. */
  const dirty = useRef(false);

  const current = events.find((event) => event.id === draft.id);
  const galleryUrl = current && typeof window !== "undefined" ? `${window.location.origin}/g/${current.galleryCode}` : "";

  /** Refreshes the lists. An edited draft is kept, an untouched one is refreshed: this also runs when returning from another master tab. */
  async function reload() {
    try {
      const [response, templateList] = await Promise.all([
        fetch("/api/events", { cache: "no-store" }),
        fetchTemplates(),
      ]);
      if (!response.ok) throw new Error(await errorFrom(response));
      const body: { events: AdminEvent[] } = await response.json();
      // After the admin session ends, the API answers with the kiosk's list (no gallery codes) if this browser is also a kiosk.
      if (body.events.some((event) => !event.galleryCode)) throw new Error("Sesi admin berakhir. Masukkan PIN lagi.");
      setEvents(body.events);
      setTemplates(templateList);
      const keep = dirty.current;
      setDraft((value) => {
        if (keep) return value;
        const fresh = value === NEW_EVENT ? body.events[0] : body.events.find((event) => event.id === value.id);
        return fresh ? { ...fresh } : value;
      });
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Daftar event tidak dapat dimuat.");
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => reload());
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!galleryUrl) {
      void Promise.resolve().then(() => !cancelled && setQr(""));
    } else {
      QRCode.toDataURL(galleryUrl, { width: 600, margin: 2, errorCorrectionLevel: "M" })
        .then((url) => !cancelled && setQr(url))
        .catch(() => !cancelled && setQr(""));
    }
    return () => {
      cancelled = true;
    };
  }, [galleryUrl]);

  function update(changes: Partial<Draft>) {
    if (busy) return; // The saved event replaces the draft when the request finishes.
    dirty.current = true;
    setDraft((value) => ({ ...value, ...changes }));
    setMessage("");
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const payload = JSON.stringify({
        name: draft.name,
        templateId: draft.templateId,
        retentionDays: draft.retentionDays,
        ...(draft.id ? { isActive: draft.isActive } : {}),
      });
      const response = await fetch(draft.id ? `/api/events/${draft.id}` : "/api/events", {
        method: draft.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
      });
      if (!response.ok) throw new Error(await errorFrom(response));
      const { event }: { event: AdminEvent } = await response.json();
      // Straight from the answer: if a refetch failed here, the form would still say "Buat event" and create it twice.
      setEvents((list) => (draft.id ? list.map((item) => (item.id === event.id ? event : item)) : [event, ...list]));
      dirty.current = false;
      setDraft({ ...event });
      setMessage(draft.id ? "Event tersimpan." : "Event dibuat. Pilih event ini di halaman setup kiosk.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Event belum dapat disimpan.");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(galleryUrl);
      setMessage("Link galeri disalin.");
    } catch {
      setError("Tidak dapat menyalin. Salin link secara manual.");
    }
  }

  return (
    <section className="master-layout" aria-label="Pengaturan event">
      <div className="camera-controls">
        <p className="section-kicker">EVENT</p>

        <label className="field-label master-field" htmlFor="master-event">Pilih event</label>
        <select
          className="camera-select"
          id="master-event"
          value={draft.id ?? ""}
          disabled={busy || zipping}
          onChange={(event) => {
            const found = events.find((item) => item.id === event.target.value);
            dirty.current = false;
            setDraft({ ...(found ?? NEW_EVENT) });
            setMessage("");
            setError("");
          }}
        >
          <option value="">+ Event baru</option>
          {events.map((event) => (
            <option key={event.id} value={event.id}>
              {event.name}{event.isActive ? "" : " (ditutup)"} · {event.photoCount} foto{event.ownerName ? ` · ${event.ownerName}` : ""}
            </option>
          ))}
        </select>

        <label className="field-label master-field" htmlFor="master-event-name">Nama event</label>
        <input
          id="master-event-name"
          className="camera-select"
          value={draft.name}
          maxLength={MAX_EVENT_NAME}
          placeholder="mis. Natal Jemaat Satria Kasih 2026"
          onChange={(event) => update({ name: event.target.value })}
        />

        <label className="field-label master-field" htmlFor="master-event-template">Template</label>
        <select
          className="camera-select"
          id="master-event-template"
          value={draft.templateId}
          onChange={(event) => update({ templateId: event.target.value })}
        >
          {!templates.some((item) => item.id === draft.templateId) && (
            <option value={draft.templateId}>(template sudah dihapus)</option>
          )}
          {templates.map((item) => (
            <option key={item.id} value={item.id}>{item.name} · {item.slots.length} foto</option>
          ))}
        </select>

        <label className="field-label master-field" htmlFor="master-event-retention">Foto disimpan (hari)</label>
        <input
          id="master-event-retention"
          className="camera-select"
          type="number"
          min={1}
          max={30}
          value={draft.retentionDays}
          onChange={(event) => update({ retentionDays: Number(event.target.value) })}
        />
        <p className="camera-help">Setelah itu foto dan galeri otomatis terhapus (maks. 30 hari).</p>

        {draft.id && (
          <label className="master-check">
            <input
              type="checkbox"
              checked={draft.isActive}
              onChange={(event) => update({ isActive: event.target.checked })}
            />
            Event aktif (bisa dipilih di kiosk dan menerima foto baru)
          </label>
        )}

        <div className="camera-actions">
          <button className="button button-primary" type="button" onClick={save} disabled={busy}>
            {busy ? "Menyimpan…" : draft.id ? "Simpan event" : "Buat event"}
          </button>
        </div>

        {message && <p className="camera-help master-note" role="status">{message}</p>}
        {error && <p className="camera-error" role="alert">{error}</p>}
      </div>

      <div className="master-preview">
        {current ? (
          <div className="gallery-share">
            <p className="section-kicker">LINK GALERI UNTUK TAMU</p>
            {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
            {qr && <img className="gallery-share-qr" src={qr} alt={`QR galeri ${current.name}`} />}
            <code className="gallery-share-link">{galleryUrl}</code>
            <div className="gallery-share-actions">
              <button className="button-secondary" type="button" onClick={copyLink}>Salin link</button>
              {qr && (
                <a className="button-secondary" href={qr} download={`qr-galeri-${current.id.slice(0, 8)}.png`}>
                  Unduh QR
                </a>
              )}
              <a className="button-secondary" href={galleryUrl} target="_blank" rel="noreferrer">Buka galeri</a>
            </div>
            <p className="camera-help">
              Cetak atau tampilkan QR ini di lokasi. Siapa pun yang memegang link ini bisa melihat semua foto event.
            </p>
          </div>
        ) : (
          <p className="camera-help">Simpan event dulu untuk mendapatkan link dan QR galeri.</p>
        )}
      </div>
      {current && <EventPhotos key={current.id} eventId={current.id} onDeleted={() => void reload()} onZipping={setZipping} />}
    </section>
  );
}
