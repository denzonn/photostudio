"use client";

import { useEffect, useState, type FormEvent } from "react";

interface Account {
  id: string;
  name: string;
  isActive: boolean;
  kioskPinSet: boolean;
  eventCount: number;
}

const PIN_PATTERN = /^\d{6,12}$/;

async function errorFrom(response: Response) {
  const body: { error?: string } = await response.json().catch(() => ({}));
  return body.error || "Permintaan gagal.";
}

const pinInput = {
  className: "camera-select",
  type: "password",
  inputMode: "numeric" as const,
  autoComplete: "off",
  maxLength: 12,
};

/** /master section for the main admin: create photobooth admins, reset their PIN, (de)activate. */
export default function AdminsMaster() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const selected = accounts?.find((account) => account.id === selectedId) ?? null;

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admins", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await errorFrom(response));
        return (await response.json()) as { admins: Account[] };
      })
      .then((body) => !cancelled && setAccounts(body.admins))
      .catch((reason: Error) => !cancelled && setError(reason.message));
    return () => {
      cancelled = true;
    };
  }, []);

  function select(id: string) {
    setSelectedId(id);
    setName(accounts?.find((account) => account.id === id)?.name ?? "");
    setPin("");
    setMessage("");
    setError("");
  }

  async function send(payload: Record<string, unknown>, done: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(selected ? `/api/admins/${selected.id}` : "/api/admins", {
        method: selected ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error(await errorFrom(response));
      const body = (await response.json()) as { admins: Account[] };
      setAccounts(body.admins);
      if (!selected) setName("");
      setPin("");
      setMessage(done);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Akun belum dapat disimpan.");
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError("Nama wajib diisi.");
    if (selected) {
      if (pin && !PIN_PATTERN.test(pin)) return setError("PIN harus 6–12 angka.");
      return send({ name, ...(pin ? { pin } : {}) }, pin ? "Disimpan. Admin ini harus masuk lagi dengan PIN baru." : "Disimpan.");
    }
    if (!PIN_PATTERN.test(pin)) return setError("PIN harus 6–12 angka.");
    return send({ name, pin }, `Akun ${name.trim()} dibuat. Beri tahu PIN-nya ke orangnya.`);
  }

  return (
    <section className="master-layout" aria-label="Admin photobooth">
      <form className="camera-controls" onSubmit={save}>
        <p className="section-kicker">ADMIN PHOTOBOOTH</p>
        <p className="camera-help master-note">
          Tiap admin masuk master dengan PIN-nya sendiri dan hanya melihat event & template miliknya.
          PIN kiosk diatur sendiri oleh admin itu.
        </p>
        <label className="field-label master-field" htmlFor="master-admin-account">Akun</label>
        <select
          id="master-admin-account"
          className="camera-select"
          value={selectedId}
          disabled={!accounts || busy}
          onChange={(event) => select(event.target.value)}
        >
          <option value="">+ Admin baru</option>
          {accounts?.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}{account.isActive ? "" : " (nonaktif)"} · {account.eventCount} event
              {account.kioskPinSet ? "" : " · PIN kiosk belum ada"}
            </option>
          ))}
        </select>
        <label className="field-label master-field" htmlFor="master-admin-name">Nama</label>
        <input
          id="master-admin-name"
          className="camera-select"
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <label className="field-label master-field" htmlFor="master-admin-pin">
          {selected ? "PIN login baru (kosongkan jika tidak diganti)" : "PIN login (6–12 angka)"}
        </label>
        <input id="master-admin-pin" {...pinInput} value={pin} onChange={(event) => setPin(event.target.value.trim())} />
        <div className="camera-actions">
          <button className="button button-primary" type="submit" disabled={!accounts || busy}>
            {busy ? "Menyimpan…" : selected ? "Simpan" : "Buat akun"}
          </button>
          {selected && (
            <button
              className="button button-secondary"
              type="button"
              disabled={busy}
              onClick={() =>
                send(
                  { isActive: !selected.isActive },
                  selected.isActive ? "Akun dinonaktifkan dan langsung keluar dari master & kiosk." : "Akun diaktifkan lagi.",
                )
              }
            >
              {selected.isActive ? "Nonaktifkan" : "Aktifkan"}
            </button>
          )}
        </div>
        {message && <p className="camera-help master-note" role="status">{message}</p>}
        {error && <p className="camera-error" role="alert">{error}</p>}
      </form>
    </section>
  );
}
