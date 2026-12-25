"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";

const RETRY_MS = 5000;
const CHECK_FAILED = "Tidak dapat memeriksa sesi. Periksa koneksi internet.";

/**
 * PIN gate. Default: the kiosk gate for `/setup` and `/capture` (the PIN decides whose events
 * the kiosk shows). With `endpoint="/api/admin/session"` it guards `/master`.
 */
export default function KioskGate({
  children,
  endpoint = "/api/kiosk/session",
  label = "PIN operator kiosk",
  submitText = "Buka kiosk",
}: {
  children: ReactNode;
  endpoint?: string;
  label?: string;
  submitText?: string;
}) {
  const [state, setState] = useState<"checking" | "locked" | "open">("checking");
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let retryTimer = 0;
    // A failed check says nothing about the session: an open gate stays open (the API still checks
    // every request), a closed one offers the PIN and keeps checking (nobody may be at /display).
    const check = (isRetry: boolean) => {
      fetch(endpoint, { cache: "no-store" })
        .then((response) => {
          if (!response.ok) throw new Error("session check failed");
          return response.json();
        })
        .then((result: { authenticated?: boolean }) => {
          if (cancelled) return;
          if (result.authenticated) setState("open");
          else if (!isRetry) setState("locked"); // on a retry: already locked, or just opened by PIN
          setMessage((current) => (current === CHECK_FAILED ? "" : current)); // keep a PIN error
        })
        .catch(() => {
          if (cancelled) return;
          setState((current) => (current === "open" ? current : "locked"));
          if (!isRetry) setMessage(CHECK_FAILED);
          retryTimer = window.setTimeout(() => check(true), RETRY_MS);
        });
    };
    check(false);
    return () => {
      cancelled = true;
      window.clearTimeout(retryTimer);
    };
  }, [endpoint]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(endpoint, {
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
        <p className="kiosk-gate-status" role="status">Memeriksa sesi…</p>
      </div>
    );
  }

  return (
    <div className="kiosk-gate">
      <form className="kiosk-gate-form" onSubmit={submit}>
        <label className="field-label" htmlFor="kiosk-pin">{label}</label>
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
          {busy ? "Memeriksa…" : submitText}
        </button>
        {message && <p className="camera-error" role="alert">{message}</p>}
      </form>
    </div>
  );
}
