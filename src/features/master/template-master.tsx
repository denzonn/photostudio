"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { fetchTemplates } from "@/lib/templates/client";
import {
  BUILTIN_TEMPLATE,
  MAX_FRAME_BYTES,
  MAX_FRAME_SIDE,
  MAX_TEMPLATE_NAME,
  MAX_TEMPLATE_SLOTS,
  MIN_FRAME_SIDE,
  readPngInfo,
  type PhotoTemplate,
  type TemplateSlot,
} from "@/lib/templates/model";
import SlotEditor from "./slot-editor";

/** Any see-through pixel? Checked on a small copy: photo holes are big enough to survive the downscale. */
function hasTransparentPixel(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 200;
  const context = canvas.getContext("2d");
  if (!context) return true;
  context.drawImage(image, 0, 0, 200, 200);
  return context.getImageData(0, 0, 200, 200).data.some((value, index) => index % 4 === 3 && value < 255);
}

/** What is being edited: an existing template (`id`) or a new upload (`file`). */
interface Draft {
  id?: string;
  file?: File;
  name: string;
  frameUrl: string;
  width: number;
  height: number;
  slots: TemplateSlot[];
  builtin: boolean;
}

const OPAQUE_FRAME =
  "Frame ini tidak punya area transparan, jadi foto kamera akan tertutup frame. " +
  "Hapus foto contoh / kosongkan bagian foto sampai transparan, lalu ekspor ulang sebagai PNG.";

const NEW_SLOT: TemplateSlot = { cx: 0.5, cy: 0.5, w: 0.6, h: 0.25, rotation: 0 };

const toDraft = (template: PhotoTemplate): Draft => ({ ...template, slots: template.slots.map((s) => ({ ...s })) });

function readImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("File tidak dapat dibaca sebagai gambar."));
    image.src = url;
  });
}

async function errorFrom(response: Response) {
  const body: { error?: string } = await response.json().catch(() => ({}));
  return body.error || "Permintaan gagal.";
}

export default function TemplateMaster() {
  const [templates, setTemplates] = useState<PhotoTemplate[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [selectedSlot, setSelectedSlot] = useState(0);
  /** Raw text while the rotation number is typed; a lone "-" reads as "" and must not become 0. */
  const [rotationText, setRotationText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const previewUrl = useRef<string | null>(null);
  /** The draft has unsaved edits. */
  const dirty = useRef(false);

  /** Loads the list. An edited draft is kept, an untouched one is refreshed: this also runs when returning from another master tab. */
  async function reload() {
    try {
      const list = await fetchTemplates();
      setTemplates(list);
      const keep = dirty.current;
      setDraft((current) => {
        if (current && (keep || current.file)) return current;
        const fresh = current ? list.find((item) => item.id === current.id) : list[0];
        return fresh ? toDraft(fresh) : current;
      });
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Daftar template tidak dapat dimuat.");
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => reload());
  }, []);

  function show(template: PhotoTemplate) {
    dirty.current = false;
    setDraft(toDraft(template));
    setSelectedSlot(0);
    setRotationText(null);
  }

  function update(changes: Partial<Draft>) {
    if (busy) return; // The saved template replaces the draft when the request finishes.
    dirty.current = true;
    setDraft((current) => (current ? { ...current, ...changes } : current));
    setMessage("");
  }

  function updateSlot(changes: Partial<TemplateSlot>) {
    if (!draft) return;
    update({ slots: draft.slots.map((slot, index) => (index === selectedSlot ? { ...slot, ...changes } : slot)) });
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setMessage("");

    if (file.type !== "image/png") return setError("Frame harus berupa file PNG (dengan lubang transparan).");
    if (file.size > MAX_FRAME_BYTES) return setError("Ukuran frame maksimal 5 MB.");

    const bytes = await file.arrayBuffer().catch(() => null);
    if (!bytes) return setError("File tidak dapat dibaca.");
    const info = readPngInfo(new Uint8Array(bytes));
    if (!info) return setError("File ini bukan PNG yang valid.");
    if (!info.hasAlpha) return setError(OPAQUE_FRAME);

    const url = URL.createObjectURL(file);
    try {
      const image = await readImage(url);
      const size = { width: image.naturalWidth, height: image.naturalHeight };
      const sides = [size.width, size.height];
      if (sides.some((side) => side < MIN_FRAME_SIDE || side > MAX_FRAME_SIDE)) {
        URL.revokeObjectURL(url);
        return setError(
          `Ukuran frame ${size.width}×${size.height} px. Harus ${MIN_FRAME_SIDE}–${MAX_FRAME_SIDE} px per sisi.`,
        );
      }
      if (!hasTransparentPixel(image)) {
        // An alpha channel alone is not enough: every pixel may still be solid.
        URL.revokeObjectURL(url);
        return setError(OPAQUE_FRAME);
      }
      // Not in an effect cleanup: that also runs when this tab is only hidden, and would break the preview.
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
      previewUrl.current = url;
      setDraft({
        file,
        name: file.name.replace(/\.png$/i, "").slice(0, MAX_TEMPLATE_NAME),
        frameUrl: url,
        ...size,
        slots: [{ ...NEW_SLOT }],
        builtin: false,
      });
      setSelectedSlot(0);
      setRotationText(null);
      setMessage("Frame dimuat. Atur kotak foto, lalu tekan Simpan.");
    } catch (reason) {
      URL.revokeObjectURL(url);
      setError(reason instanceof Error ? reason.message : "File tidak dapat dibaca.");
    }
  }

  async function save() {
    if (!draft || draft.builtin || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      let response: Response;
      if (draft.file) {
        const form = new FormData();
        form.set("name", draft.name);
        form.set("slots", JSON.stringify(draft.slots));
        form.set("frame", draft.file);
        response = await fetch("/api/templates", { method: "POST", body: form });
      } else {
        response = await fetch(`/api/templates/${draft.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: draft.name, slots: draft.slots }),
        });
      }
      if (!response.ok) throw new Error(await errorFrom(response));
      const { template }: { template: PhotoTemplate } = await response.json();
      // Straight from the answer: if a refetch failed here, saving again would upload the template twice.
      setTemplates((list) =>
        draft.id ? list.map((item) => (item.id === template.id ? template : item)) : [...list, template],
      );
      show(template);
      setMessage("Template tersimpan. Pilih di halaman setup untuk dipakai.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Template belum dapat disimpan.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!draft?.id || draft.builtin || busy) return;
    if (!window.confirm(`Hapus template "${draft.name}"? Kiosk yang memakainya harus memilih template lain.`)) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/templates/${draft.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await errorFrom(response));
      const rest = templates.filter((item) => item.id !== draft.id);
      setTemplates(rest);
      show(rest[0] ?? BUILTIN_TEMPLATE);
      setMessage("Template dihapus.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Template belum dapat dihapus.");
    } finally {
      setBusy(false);
    }
  }

  const slot = draft?.slots[selectedSlot];
  const readOnly = !draft || draft.builtin;

  return (
    <section className="master-layout" aria-label="Pengaturan template">
      <div className="camera-controls">
        <p className="section-kicker">TEMPLATE</p>

        <label className="field-label master-field" htmlFor="master-template">Pilih template</label>
        <select
          className="camera-select"
          id="master-template"
          value={draft?.file ? "" : (draft?.id ?? "")}
          disabled={busy}
          onChange={(event) => {
            const found = templates.find((item) => item.id === event.target.value);
            if (found) {
              show(found);
              setMessage("");
              setError("");
            }
          }}
        >
          {draft?.file && <option value="">(Upload baru, belum disimpan)</option>}
          {templates.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} · {item.slots.length} foto
            </option>
          ))}
        </select>

        <label className="button-secondary master-upload">
          + Upload frame PNG
          <input type="file" accept="image/png" onChange={chooseFile} disabled={busy} hidden />
        </label>
        <p className="camera-help">
          PNG dengan lubang transparan di posisi foto, maks. 5 MB, {MIN_FRAME_SIDE}–{MAX_FRAME_SIDE} px per sisi.
        </p>

        {draft && (
          <>
            <label className="field-label" htmlFor="master-name">Nama</label>
            <input
              id="master-name"
              className="camera-select"
              value={draft.name}
              maxLength={MAX_TEMPLATE_NAME}
              disabled={readOnly}
              onChange={(event) => update({ name: event.target.value })}
            />

            {readOnly ? (
              <p className="camera-help master-note">Template bawaan hanya bisa dilihat.</p>
            ) : (
              <>
                <p className="field-label master-field">
                  Foto {selectedSlot + 1} dari {draft.slots.length}
                </p>
                {slot && (
                  <div className="master-rotation">
                    <label className="field-label" htmlFor="master-rotation">Rotasi</label>
                    <input
                      id="master-rotation"
                      type="range"
                      min={-45}
                      max={45}
                      step={0.5}
                      value={clampRotation(slot.rotation)}
                      onChange={(event) => updateSlot({ rotation: Number(event.target.value) })}
                    />
                    <input
                      className="master-number"
                      type="number"
                      min={-180}
                      max={180}
                      step={0.5}
                      value={rotationText ?? slot.rotation}
                      aria-label="Rotasi dalam derajat"
                      onChange={(event) => {
                        setRotationText(event.target.value);
                        const value = Number(event.target.value);
                        if (event.target.value && Number.isFinite(value)) updateSlot({ rotation: Math.min(180, Math.max(-180, value)) });
                      }}
                      onBlur={() => setRotationText(null)}
                    />
                    <span>°</span>
                  </div>
                )}
                <div className="camera-actions">
                  <button
                    className="button-secondary"
                    type="button"
                    disabled={busy || draft.slots.length >= MAX_TEMPLATE_SLOTS}
                    onClick={() => {
                      update({ slots: [...draft.slots, { ...NEW_SLOT }] });
                      setSelectedSlot(draft.slots.length);
                    }}
                  >
                    + Tambah foto
                  </button>
                  <button
                    className="button-secondary"
                    type="button"
                    disabled={busy || draft.slots.length <= 1}
                    onClick={() => {
                      update({ slots: draft.slots.filter((_, index) => index !== selectedSlot) });
                      setSelectedSlot(Math.max(0, selectedSlot - 1));
                    }}
                  >
                    Hapus foto {selectedSlot + 1}
                  </button>
                </div>
                <div className="camera-actions">
                  <button className="button button-primary" type="button" onClick={save} disabled={busy}>
                    {busy ? "Menyimpan…" : "Simpan"}
                  </button>
                  {draft.id && (
                    <button className="button-secondary master-delete" type="button" onClick={remove} disabled={busy}>
                      Hapus template
                    </button>
                  )}
                </div>
              </>
            )}
          </>
        )}

        {message && <p className="camera-help master-note" role="status">{message}</p>}
        {error && <p className="camera-error" role="alert">{error}</p>}
      </div>

      <div className="master-preview">
        {draft ? (
          <SlotEditor
            frameUrl={draft.frameUrl}
            width={draft.width}
            height={draft.height}
            slots={draft.slots}
            selected={selectedSlot}
            readOnly={readOnly}
            onSelect={(index) => {
              setSelectedSlot(index);
              setRotationText(null);
            }}
            onChange={(slots) => update({ slots })}
          />
        ) : (
          <p className="kiosk-gate-status" role="status">Memuat template…</p>
        )}
        {!readOnly && (
          <p className="camera-help">
            Seret kotak untuk memindahkan, tarik sudut kanan bawah untuk mengubah ukuran. Nomor = urutan foto.
          </p>
        )}
      </div>
    </section>
  );
}

const clampRotation = (value: number) => Math.min(45, Math.max(-45, value));
