"use client";

import { useEffect, useState } from "react";
import { TEMPLATE_STORAGE_KEY } from "@/lib/client/storage-keys";
import { fetchTemplates, getSelectedTemplateId } from "@/lib/templates/client";
import { BUILTIN_TEMPLATE, type PhotoTemplate } from "@/lib/templates/model";

/** Template dropdown for /setup; the choice is stored on this kiosk device. */
export default function TemplatePicker() {
  const [templates, setTemplates] = useState<PhotoTemplate[]>([BUILTIN_TEMPLATE]);
  const [selectedId, setSelectedId] = useState(BUILTIN_TEMPLATE.id);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    const storedId = getSelectedTemplateId();
    fetchTemplates()
      .then((list) => {
        if (cancelled) return;
        setTemplates(list);
        if (list.some((item) => item.id === storedId)) {
          setSelectedId(storedId);
        } else {
          window.localStorage.setItem(TEMPLATE_STORAGE_KEY, BUILTIN_TEMPLATE.id);
          setMessage("Template sebelumnya sudah dihapus; kembali ke template bawaan.");
        }
      })
      .catch(() => {
        if (!cancelled) setMessage("Daftar template tidak dapat dimuat. Periksa koneksi internet.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selected = templates.find((item) => item.id === selectedId);

  return (
    <div className="template-picker">
      <label className="field-label" htmlFor="template-select">Template frame</label>
      <select
        className="camera-select"
        id="template-select"
        value={selectedId}
        onChange={(event) => {
          setSelectedId(event.target.value);
          setMessage("");
          window.localStorage.setItem(TEMPLATE_STORAGE_KEY, event.target.value);
        }}
      >
        {templates.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name} · {item.slots.length} foto
          </option>
        ))}
      </select>
      {selected && (
        // eslint-disable-next-line @next/next/no-img-element -- frames may come from Supabase Storage
        <img className="template-picker-thumb" src={selected.frameUrl} alt={`Frame ${selected.name}`} />
      )}
      {message && <p className="camera-help" role="status">{message}</p>}
    </div>
  );
}
