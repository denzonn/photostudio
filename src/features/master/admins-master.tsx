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
      .then((body) => {
        if (cancelled) return;
        setAccounts(body.admins);
        setError("");
      })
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

  /** POST (new account) or PATCH `target`; the API answers with the fresh list either way. */
  async function send(target: Account | null, payload: Record<string, unknown>, done: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(target ? `/api/admins/${target.id}` : "/api/admins", {
        method: target ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error(await errorFrom(response));
      const body = (await response.json()) as { admins: Account[] };
      setAccounts(body.admins);
      setMessage(done);
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Akun belum dapat disimpan.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError("Nama wajib diisi.");
    if (selected) {
      if (pin && !PIN_PATTERN.test(pin)) return setError("PIN harus 6–12 angka.");
      const ok = await send(selected, { name, ...(pin ? { pin } : {}) }, pin ? "Disimpan. Admin ini harus masuk lagi dengan PIN baru." : "Disimpan.");
      if (ok) setPin("");
      return;
    }
    if (!PIN_PATTERN.test(pin)) return setError("PIN harus 6–12 angka.");
    if (await send(null, { name, pin }, `Akun ${name.trim()} dibuat. Beri tahu PIN-nya ke orangnya.`)) {
      setName("");
      setPin("");
    }
  }

  function toggleActive(account: Account) {
    if (account.isActive && !window.confirm(`Nonaktifkan ${account.name}? Ia langsung keluar dari master dan kiosk.`)) return;
    void send(account, { isActive: !account.isActive }, account.isActive ? `${account.name} dinonaktifkan.` : `${account.name} diaktifkan lagi.`);
  }

  return (
    <section className="master-layout" aria-label="Admin photobooth">
      <form className="camera-controls" onSubmit={save}>
        <p className="section-kicker">{selected ? `UBAH: ${selected.name.toUpperCase()}` : "TAMBAH ADMIN"}</p>
        <p className="camera-help master-note">
          Tiap admin masuk master dengan PIN-nya sendiri dan hanya melihat event & template miliknya.
          PIN kiosk diatur sendiri oleh admin itu.
        </p>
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
            {busy ? "Menyimpan…" : selected ? "Simpan perubahan" : "Buat akun"}
          </button>
          {selected && (
            <button className="button button-secondary" type="button" disabled={busy} onClick={() => select("")}>
              Batal
            </button>
          )}
        </div>
        {message && <p className="camera-help master-note" role="status">{message}</p>}
        {error && <p className="camera-error" role="alert">{error}</p>}
      </form>

      <div className="camera-controls">
        <p className="section-kicker">DAFTAR ADMIN PHOTOBOOTH ({accounts?.length ?? 0})</p>
        {!accounts ? (
          <p className="camera-help master-note">Memuat…</p>
        ) : accounts.length === 0 ? (
          <p className="camera-help master-note">Belum ada admin photobooth. Tambahkan di formulir.</p>
        ) : (
          <ul className="admin-list">
            {accounts.map((account) => (
              <li key={account.id} className={`admin-row${account.id === selectedId ? " is-selected" : ""}${account.isActive ? "" : " is-inactive"}`}>
                <div className="admin-row-info">
                  <strong>{account.name}</strong>
                  <span>
                    {account.isActive ? "Aktif" : "Nonaktif"} · {account.eventCount} event ·{" "}
                    {account.kioskPinSet ? "PIN kiosk sudah ada" : "PIN kiosk belum ada"}
                  </span>
                </div>
                <div className="admin-row-actions">
                  <button className="button button-secondary" type="button" disabled={busy} onClick={() => select(account.id)}>
                    Ubah
                  </button>
                  <button className="button button-secondary" type="button" disabled={busy} onClick={() => toggleActive(account)}>
                    {account.isActive ? "Nonaktifkan" : "Aktifkan"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
