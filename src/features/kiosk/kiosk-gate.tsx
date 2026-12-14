"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";

/**
 * Optional PIN gate wrapping `/setup` and `/capture`.
 * Controlled server-side by `KIOSK_AUTH_ENABLED`: when disabled, `/api/kiosk/session`
 * immediately reports `authenticated: true` and renders `children`.
 */
export default function KioskGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"checking" | "locked" | "open">("checking");
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/kiosk/session", { cache: "no-store" })
      .then((response) => response.json())
      .then((result: { authenticated?: boolean }) => {
        if (!cancelled) setState(result.authenticated ? "open" : "locked");
      })
      .catch(() => {
        if (!cancelled) {
          setState("locked");
          setMessage("Tidak dapat memeriksa sesi kiosk. Periksa koneksi internet.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/kiosk/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const result: { error?: string } = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Gagal masuk.");
      setState("open");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Gagal masuk.");
    } finally {
      setPin("");
      setBusy(false);
    }
  }

  if (state === "open") return <>{children}</>;

  if (state === "checking") {
    return (
      <div className="kiosk-gate">
        <p className="kiosk-gate-status" role="status">Memeriksa sesi kiosk…</p>
      </div>
    );
  }

  return (
    <div className="kiosk-gate">
      <form className="kiosk-gate-form" onSubmit={submit}>
        <label className="field-label" htmlFor="kiosk-pin">PIN operator kiosk</label>
        <input
          id="kiosk-pin"
          className="kiosk-gate-input"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          value={pin}
          onChange={(event) => setPin(event.target.value)}
        />
        <button className="button button-primary" type="submit" disabled={busy || pin.length === 0}>
          {busy ? "Memeriksa…" : "Buka kiosk"}
        </button>
        {message && <p className="camera-error" role="alert">{message}</p>}
      </form>
    </div>
  );
}
