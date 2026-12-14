"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";

interface QrModalProps {
  qrDataUrl: string;
  expiresAt: string;
  message: string;
  isGenerating: boolean;
  isUploading: boolean;
  /** Show "retry upload" (upload failed and the collage is still in memory). */
  canRetryUpload: boolean;
  /** Show "refresh QR" (the photo is already stored online). */
  canRefresh: boolean;
  onRetryUpload: () => void;
  onRefresh: () => void;
  /** Closing ends the session and starts a new one. */
  onClose: () => void;
}

export default function QrModal({
  qrDataUrl,
  expiresAt,
  message,
  isGenerating,
  isUploading,
  canRetryUpload,
  canRefresh,
  onRetryUpload,
  onRefresh,
  onClose,
}: QrModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeButtonRef.current?.focus();
  }, []);

  return (
    <div
      className="capture-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="capture-qr-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="capture-qr-title"
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
      >
        <button
          ref={closeButtonRef}
          className="capture-qr-close"
          type="button"
          aria-label="Tutup kode QR dan mulai sesi baru"
          onClick={onClose}
        >
          ×
        </button>
        <p className="section-kicker">SIAP DIBAGIKAN</p>
        <h2 id="capture-qr-title">Pindai untuk melihat foto.</h2>
        <p className="capture-qr-modal-note">
          Foto terbuka di browser. Tekan dan tahan gambar untuk menyimpannya ke ponsel.
        </p>
        {qrDataUrl ? (
          <Image
            className="capture-qr-modal-image"
            src={qrDataUrl}
            alt="Kode QR untuk mengunduh foto"
            width={240}
            height={240}
            unoptimized
          />
        ) : (
          <div className="capture-qr-placeholder" role="status">
            {isGenerating || isUploading ? "Menyiapkan kode QR…" : "Kode QR belum tersedia."}
          </div>
        )}
        {expiresAt && (
          <p className="capture-qr-expiry">
            Berlaku hingga{" "}
            {new Date(expiresAt).toLocaleString("id-ID", {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
            .
          </p>
        )}
        {message && (
          <p className="capture-qr-error" role="alert">
            {message}
          </p>
        )}
        <div className="capture-qr-modal-actions">
          {canRetryUpload && (
            <button className="capture-api-retry" type="button" onClick={onRetryUpload}>
              Coba simpan online lagi
            </button>
          )}
          {canRefresh && (
            <button
              className="capture-api-retry"
              type="button"
              onClick={onRefresh}
              disabled={isGenerating}
            >
              {isGenerating ? "Memperbarui kode…" : "Perbarui kode QR"}
            </button>
          )}
          <button className="capture-qr-reset" type="button" onClick={onClose}>
            Tutup &amp; mulai foto baru
          </button>
        </div>
      </section>
    </div>
  );
}
