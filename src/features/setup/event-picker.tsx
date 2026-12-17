"use client";

import { useEffect, useState } from "react";
import { EVENT_STORAGE_KEY } from "@/lib/client/storage-keys";
import { fetchEventsWithTemplates, getSelectedEventId } from "@/lib/events/client";
import type { KioskEvent } from "@/lib/events/model";
import type { PhotoTemplate } from "@/lib/templates/model";

/** Event dropdown for /setup. The event decides the template; the choice is stored on this device. */
export default function EventPicker() {
  const [events, setEvents] = useState<KioskEvent[]>([]);
  const [templates, setTemplates] = useState<PhotoTemplate[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [message, setMessage] = useState("Memuat event…");

  // Loads on open and again whenever this window comes back into focus, so an event just created
  // in /master (e.g. in another tab) shows up without a manual refresh.
  useEffect(() => {
    let cancelled = false;
    const load = () => fetchEventsWithTemplates()
      .then((result) => {
        if (cancelled) return;
        const active = result.events.filter((event) => event.isActive);
        setEvents(active);
        setTemplates(result.templates);
        if (active.length === 0) {
          setMessage("Belum ada event aktif. Buat event di halaman master.");
          return;
        }
        const stored = getSelectedEventId();
        const chosen = active.some((event) => event.id === stored) ? stored : active[0].id;
        window.localStorage.setItem(EVENT_STORAGE_KEY, chosen);
        setSelectedId(chosen);
        setMessage(stored && stored !== chosen ? "Event sebelumnya sudah ditutup; dipilihkan event aktif terbaru." : "");
      })
      .catch(() => {
        if (!cancelled) setMessage("Daftar event tidak dapat dimuat. Periksa koneksi internet.");
      });
    const onVisible = () => document.visibilityState === "visible" && void load();
    void load();
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const selected = events.find((event) => event.id === selectedId);
  const template = templates.find((item) => item.id === selected?.templateId);

  return (
    <div className="template-picker">
      <label className="field-label" htmlFor="event-select">Event</label>
      <select
        className="camera-select"
        id="event-select"
        value={selectedId}
        disabled={events.length === 0}
        onChange={(event) => {
          setSelectedId(event.target.value);
          setMessage("");
          window.localStorage.setItem(EVENT_STORAGE_KEY, event.target.value);
        }}
      >
        {events.length === 0 && <option value="">Tidak ada event aktif</option>}
        {events.map((event) => (
          <option key={event.id} value={event.id}>{event.name}</option>
        ))}
      </select>
      {selected && (
        <p className="camera-help">
          Template: {template ? `${template.name} · ${template.slots.length} foto` : "tidak ditemukan — ganti di master"}
        </p>
      )}
      {template && (
        // eslint-disable-next-line @next/next/no-img-element -- frames may come from Supabase Storage
        <img className="template-picker-thumb" src={template.frameUrl} alt={`Frame ${template.name}`} />
      )}
      {message && <p className="camera-help" role="status">{message}</p>}
    </div>
  );
}
