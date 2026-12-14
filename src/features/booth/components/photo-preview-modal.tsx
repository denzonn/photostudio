"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";

interface PhotoPreviewModalProps {
  photo: string;
  /** Zero-based slot index. */
  index: number;
  onRetake: () => void;
  onClose: () => void;
}

export default function PhotoPreviewModal({ photo, index, onRetake, onClose }: PhotoPreviewModalProps) {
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
        className="capture-photo-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="capture-photo-title"
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
      >
        <button
          ref={closeButtonRef}
          className="capture-qr-close"
          type="button"
          aria-label="Tutup pratinjau foto"
          onClick={onClose}
        >
          ×
        </button>
        <div className="capture-photo-modal-heading">
          <p className="section-kicker">FOTO {index + 1}</p>
          <h2 id="capture-photo-title">Pratinjau foto</h2>
        </div>
        <div className="capture-photo-preview-stage">
          <Image
            src={photo}
            alt={`Pratinjau foto ${index + 1}`}
            fill
            sizes="(max-width: 760px) 90vw, 84vw"
            unoptimized
          />
        </div>
        <div className="capture-photo-modal-actions">
          <button className="button button-primary" type="button" onClick={onRetake}>
            Ulangi foto ini
          </button>
          <button className="button-secondary" type="button" onClick={onClose}>
            Kembali
          </button>
        </div>
      </section>
    </div>
  );
}
