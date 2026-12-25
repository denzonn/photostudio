"use client";

import { useEffect, useState, type FormEvent } from "react";

interface PinStatus {
  role: "super" | "admin";
  kioskPinSet: boolean;
  adminPinSource?: "master" | "env" | "none";
}

const PIN_PATTERN = /^\d{6,12}$/;

async function errorFrom(response: Response) {
  const body: { error?: string } = await response.json().catch(() => ({}));
  return body.error || "Permintaan gagal.";
}

/**
 * /master section: the logged-in admin's own kiosk PIN (it decides which events a kiosk shows), and
 * for the main admin also their admin PIN.
 */
export default function PinMaster() {
  const [status, setStatus] = useState<PinStatus | null>(null);
  const [kioskPin, setKioskPin] = useState("");
  const [currentAdminPin, setCurrentAdminPin] = useState("");
  const [adminPin, setAdminPin] = useState("");
  const [adminPinAgain, setAdminPinAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/pins", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await errorFrom(response));
        return response.json() as Promise<PinStatus>;
      })
      .then((next) => {
        if (cancelled) return;
        setStatus(next);
        setError("");
      })
      .catch((reason: Error) => !cancelled && setError(reason.message));
    return () => {
      cancelled = true;
    };
  }, []);

  async function send(payload: Record<string, unknown>, done: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/pins", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error(await errorFrom(response));
      setStatus(await response.json());
      setMessage(done);
      return true;
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "PIN belum dapat disimpan.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveKiosk(event: FormEvent) {
    event.preventDefault();
    if (!PIN_PATTERN.test(kioskPin))
      return setError("PIN kiosk harus 6–12 angka.");
    const ok = await send(
      { kioskPin },
      "PIN kiosk disimpan. Perangkat kiosk harus memasukkan PIN baru.",
    );
    if (ok) setKioskPin("");
  }

  async function saveAdmin(event: FormEvent) {
    event.preventDefault();
    if (!PIN_PATTERN.test(adminPin))
      return setError("PIN admin baru harus 6–12 angka.");
    if (adminPin !== adminPinAgain)
      return setError("Ulangi PIN admin baru dengan benar.");
    const ok = await send(
      { adminPin, currentAdminPin },
      "PIN admin diganti. Pakai PIN baru saat masuk master lagi.",
    );
    if (ok) {
      setCurrentAdminPin("");
      setAdminPin("");
      setAdminPinAgain("");
    }
  }

  const pinInput = {
    className: "camera-select",
    type: "password",
    inputMode: "numeric" as const,
    autoComplete: "off",
    maxLength: 12,
  };

  return (
    <section className="master-layout" aria-label="Pengaturan PIN">
      <form className="camera-controls" onSubmit={saveKiosk}>
        <p className="section-kicker">PIN KIOSK</p>
        <p className="camera-help master-note">
          Dimasukkan di /setup dan /capture. Kiosk yang masuk dengan PIN ini
          hanya menampilkan event Anda.
          {status &&
            !status.kioskPinSet &&
            " Belum ada PIN kiosk: buat dulu sebelum memakai kiosk."}
        </p>
        <label className="field-label master-field" htmlFor="master-kiosk-pin">
          {status?.kioskPinSet
            ? "PIN kiosk baru (6–12 angka)"
            : "PIN kiosk (6–12 angka)"}
        </label>
        <input
          id="master-kiosk-pin"
          {...pinInput}
          value={kioskPin}
          onChange={(event) => setKioskPin(event.target.value.trim())}
        />
        <div className="camera-actions">
          <button
            className="button button-primary"
            type="submit"
            disabled={!status || busy || !kioskPin}
          >
            {busy ? "Menyimpan…" : "Simpan PIN kiosk"}
          </button>
        </div>
      </form>

      {status?.role === "super" ? (
        <form className="camera-controls" onSubmit={saveAdmin}>
          <p className="section-kicker">PIN ADMIN</p>
          <p className="camera-help master-note">
            Untuk masuk halaman master.
            {status?.adminPinSource === "env" &&
              " Saat ini memakai ADMIN_PIN_HASH dari .env."}
          </p>
          <label
            className="field-label master-field"
            htmlFor="master-admin-current"
          >
            PIN admin sekarang
          </label>
          <input
            id="master-admin-current"
            {...pinInput}
            value={currentAdminPin}
            onChange={(event) => setCurrentAdminPin(event.target.value.trim())}
          />
          <label
            className="field-label master-field"
            htmlFor="master-admin-new"
          >
            PIN admin baru
          </label>
          <input
            id="master-admin-new"
            {...pinInput}
            value={adminPin}
            onChange={(event) => setAdminPin(event.target.value.trim())}
          />
          <label
            className="field-label master-field"
            htmlFor="master-admin-again"
          >
            Ulangi PIN admin baru
          </label>
          <input
            id="master-admin-again"
            {...pinInput}
            value={adminPinAgain}
            onChange={(event) => setAdminPinAgain(event.target.value.trim())}
          />
          <div className="camera-actions">
            <button
              className="button button-primary"
              type="submit"
              disabled={!status || busy || !currentAdminPin || !adminPin}
            >
              {busy ? "Menyimpan…" : "Ganti PIN admin"}
            </button>
          </div>
          {message && (
            <p className="camera-help master-note" role="status">
              {message}
            </p>
          )}
          {error && (
            <p className="camera-error" role="alert">
              {error}
            </p>
          )}
        </form>
      ) : (
        <div className="camera-controls">
          <p className="section-kicker">PIN LOGIN</p>
          <p className="camera-help master-note">
            PIN untuk masuk master diatur oleh admin utama.
          </p>
          {message && (
            <p className="camera-help master-note" role="status">
              {message}
            </p>
          )}
          {error && (
            <p className="camera-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
