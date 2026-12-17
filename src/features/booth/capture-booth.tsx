"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CAMERA_STORAGE_KEY, MIRROR_STORAGE_KEY } from "@/lib/client/storage-keys";
import { openDisplayChannel, type DisplayMessage, type DisplayState } from "@/features/display/channel";
import { fetchEventsWithTemplates, getSelectedEventId } from "@/lib/events/client";
import type { KioskEvent } from "@/lib/events/model";
import type { PhotoTemplate } from "@/lib/templates/model";
import {
  createQrDataUrl,
  resolveShareLink,
  saveArchive as saveArchiveRequest,
  uploadCollage as uploadCollageRequest,
} from "./api";
import { captureFrame, composeCollage } from "./collage";
import PhotoPreviewModal from "./components/photo-preview-modal";
import QrModal from "./components/qr-modal";
import { LOCAL_ARCHIVE_ENABLED } from "./constants";
import type { ArchiveStatus, BoothStage, BoothStatus, Shot, UploadStatus } from "./types";

/** Loads the event chosen in /setup and its template, then renders the booth for them. */
export default function CaptureBoothLoader() {
  const [loaded, setLoaded] = useState<{ event: KioskEvent; template: PhotoTemplate } | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    const selectedId = getSelectedEventId();
    fetchEventsWithTemplates()
      .then(({ events, templates }) => {
        if (cancelled) return;
        const event = events.find((item) => item.id === selectedId);
        const template = templates.find((item) => item.id === event?.templateId);
        if (!event) setErrorMessage("Event belum dipilih. Pilih event di setup.");
        else if (!event.isActive) setErrorMessage("Event ini sudah ditutup. Pilih event lain di setup.");
        else if (!template) setErrorMessage("Template event ini sudah tidak ada. Ganti template event di master.");
        else setLoaded({ event, template });
      })
      .catch(() => {
        if (!cancelled) setErrorMessage("Event tidak dapat dimuat. Periksa koneksi internet, lalu coba lagi.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loaded) return <CaptureBooth eventId={loaded.event.id} template={loaded.template} />;

  return (
    <main className="capture-shell">
      <div className="kiosk-gate">
        {errorMessage ? (
          <div className="kiosk-gate-form">
            <p className="camera-error" role="alert">{errorMessage}</p>
            <Link className="button button-primary" href="/setup">Kembali ke setup</Link>
          </div>
        ) : (
          <p className="kiosk-gate-status" role="status">Memuat event…</p>
        )}
      </div>
    </main>
  );
}

/**
 * Photo session orchestrator: camera -> one shot per template slot -> collage -> upload -> QR.
 *
 * Async work (upload, archive, QR) is tagged with an incrementing request id kept in a ref.
 * Whenever the session changes (retake, reset) the id is bumped so late responses are ignored.
 */
function CaptureBooth({ eventId, template }: { eventId: string; template: PhotoTemplate }) {
  const slotCount = template.slots.length;
  const createEmptyShots = (): Shot[] => template.slots.map(() => null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const photosRef = useRef<Shot[]>(createEmptyShots());
  const currentShotRef = useRef(0);
  const qrRequestRef = useRef(0);
  const uploadRequestRef = useRef(0);
  const archiveRequestRef = useRef(0);
  const photoExpiresAtRef = useRef("");
  const thumbBlobRef = useRef<Blob | null>(null);

  const [status, setStatus] = useState<BoothStatus>("connecting");
  const [stage, setStage] = useState<BoothStage>("capture");
  const [errorMessage, setErrorMessage] = useState("");
  const [mirrorPreview, setMirrorPreview] = useState(true);
  const [photos, setPhotos] = useState<Shot[]>(createEmptyShots);
  const [currentShot, setCurrentShot] = useState(0);
  const [isRetakingShot, setIsRetakingShot] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [isComposing, setIsComposing] = useState(false);
  const [hasPreparedCollage, setHasPreparedCollage] = useState(false);
  const [uploadBlob, setUploadBlob] = useState<Blob | null>(null);
  const [archiveStatus, setArchiveStatus] = useState<ArchiveStatus>("idle");
  const [archiveMessage, setArchiveMessage] = useState("");
  const [uploadStatus, setUploadStatus] = useState<UploadStatus>("idle");
  const [uploadMessage, setUploadMessage] = useState("");
  const [apiSharePath, setApiSharePath] = useState("");
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState("");
  const [qrExpiresAt, setQrExpiresAt] = useState("");
  const [qrMessage, setQrMessage] = useState("");
  const [isGeneratingQr, setIsGeneratingQr] = useState(false);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [previewedPhoto, setPreviewedPhoto] = useState<{ photo: string; index: number } | null>(null);

  // The mirror preference is read after mount to keep server and client HTML identical.
  useEffect(() => {
    const storedMirror = window.localStorage.getItem(MIRROR_STORAGE_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (storedMirror === "false") setMirrorPreview(false);
  }, []);

  // Camera lifecycle: open on the capture stage, release on leaving it.
  useEffect(() => {
    if (stage !== "capture") return;

    let cancelled = false;
    const videoElement = videoRef.current;

    async function connectCamera() {
      const deviceId = window.localStorage.getItem(CAMERA_STORAGE_KEY);
      if (!deviceId) {
        setStatus("error");
        setErrorMessage("Kamera belum dikunci. Kembali ke setup untuk memilih kamera.");
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("error");
        setErrorMessage("Akses kamera tidak tersedia. Buka aplikasi melalui HTTPS atau localhost.");
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            deviceId: { exact: deviceId },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (!videoElement) throw new Error("Preview kamera tidak tersedia.");
        videoElement.srcObject = stream;
        await videoElement.play();

        stream.getVideoTracks()[0]?.addEventListener("ended", () => {
          if (!cancelled) {
            setStatus("error");
            setErrorMessage("Koneksi kamera terputus. Sambungkan kembali dari setup kamera.");
          }
        });

        if (!cancelled) setStatus("ready");
      } catch (error) {
        if (cancelled) return;
        setStatus("error");
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          setErrorMessage("Izin kamera belum diberikan. Izinkan kamera di browser, lalu coba lagi.");
        } else {
          setErrorMessage("Kamera tidak dapat dibuka. Kembali ke setup dan periksa perangkatnya.");
        }
      }
    }

    void connectCamera();

    return () => {
      cancelled = true;
      if (countdownTimerRef.current !== null) {
        window.clearTimeout(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (videoElement) videoElement.srcObject = null;
    };
  }, [stage]);

  // ---- Guest monitor (/display) -----------------------------------------------------------

  const displayState: DisplayState = {
    stage,
    template: { frameUrl: template.frameUrl, width: template.width, height: template.height, slots: template.slots },
    photos,
    currentShot,
    countdown,
    mirror: mirrorPreview,
    qrDataUrl: qrCodeDataUrl,
    uploadStatus,
  };
  const displayStateRef = useRef(displayState);
  const displayChannelRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    const channel = openDisplayChannel();
    if (!channel) return;
    displayChannelRef.current = channel;
    channel.onmessage = (message: MessageEvent<DisplayMessage>) => {
      if (message.data.type === "hello") {
        channel.postMessage({ type: "state", state: displayStateRef.current } satisfies DisplayMessage);
      }
    };
    return () => {
      channel.postMessage({ type: "closed" } satisfies DisplayMessage);
      channel.close();
      displayChannelRef.current = null;
    };
  }, []);

  useEffect(() => {
    displayStateRef.current = displayState;
    displayChannelRef.current?.postMessage({ type: "state", state: displayState } satisfies DisplayMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- displayState is rebuilt from exactly these values
  }, [stage, photos, currentShot, countdown, mirrorPreview, qrCodeDataUrl, uploadStatus]);

  function openGuestDisplay() {
    window.open("/display", "photobooth-display", "popup,width=1280,height=720");
  }

  // ---- QR -------------------------------------------------------------------------------

  function clearQr() {
    qrRequestRef.current += 1;
    setApiSharePath("");
    setQrCodeDataUrl("");
    setQrExpiresAt("");
    setQrMessage("");
    setIsGeneratingQr(false);
  }

  async function generateQrCode(sharePath: string) {
    const requestId = qrRequestRef.current + 1;
    qrRequestRef.current = requestId;
    setIsGeneratingQr(true);
    setQrMessage("");

    try {
      const link = await resolveShareLink(sharePath, photoExpiresAtRef.current);
      const dataUrl = await createQrDataUrl(link.url);
      if (requestId !== qrRequestRef.current) return;
      setQrCodeDataUrl(dataUrl);
      setQrExpiresAt(link.expiresAt);
    } catch {
      if (requestId === qrRequestRef.current) {
        setQrMessage("Kode QR belum tersedia. Coba perbarui kode QR.");
      }
    } finally {
      if (requestId === qrRequestRef.current) setIsGeneratingQr(false);
    }
  }

  function showQrModal() {
    setIsQrModalOpen(true);
    if (qrCodeDataUrl || isGeneratingQr || !apiSharePath) return;
    void generateQrCode(apiSharePath);
  }

  // ---- Upload / archive -----------------------------------------------------------------

  async function uploadCollage(blob: Blob) {
    const requestId = uploadRequestRef.current + 1;
    uploadRequestRef.current = requestId;
    setUploadStatus("uploading");
    setUploadMessage("");
    clearQr();

    const result = await uploadCollageRequest(
      blob,
      { eventId, thumb: thumbBlobRef.current },
      () => requestId !== uploadRequestRef.current,
    );
    if (!result) return; // superseded by a newer session

    if (result.ok) {
      photoExpiresAtRef.current = result.expiresAt;
      setApiSharePath(result.sharePath);
      setUploadStatus("ready");
      setUploadMessage("");
      void generateQrCode(result.sharePath);
    } else {
      setUploadStatus("error");
      setUploadMessage(`Foto belum tersimpan online: ${result.error}`);
      setQrMessage("Kode QR belum tersedia karena penyimpanan online gagal.");
    }
  }

  async function saveArchive(blob: Blob) {
    const requestId = archiveRequestRef.current + 1;
    archiveRequestRef.current = requestId;
    setArchiveStatus("saving");
    setArchiveMessage("");

    const result = await saveArchiveRequest(blob);
    if (requestId !== archiveRequestRef.current) return;

    if (result.ok) {
      setArchiveStatus("idle");
    } else {
      setArchiveStatus("error");
      setArchiveMessage(`Penyimpanan lokal gagal: ${result.error}`);
    }
  }

  /** Drops the prepared collage and cancels any in-flight upload/archive/QR work. */
  function invalidateCollage() {
    setHasPreparedCollage(false);
    setUploadBlob(null);
    archiveRequestRef.current += 1;
    uploadRequestRef.current += 1;
    setArchiveStatus("idle");
    setArchiveMessage("");
    setUploadStatus("idle");
    setUploadMessage("");
    clearQr();
  }

  async function prepareDownload() {
    const completedPhotos = photosRef.current.filter((photo): photo is string => photo !== null);
    if (completedPhotos.length !== slotCount) return;

    setIsComposing(true);
    setErrorMessage("");
    try {
      const collage = await composeCollage(completedPhotos, template, LOCAL_ARCHIVE_ENABLED);
      setHasPreparedCollage(true);
      setUploadBlob(collage.uploadBlob);
      thumbBlobRef.current = collage.thumbBlob;
      setArchiveStatus(LOCAL_ARCHIVE_ENABLED ? (collage.archiveBlob ? "saving" : "error") : "idle");
      setArchiveMessage(
        !LOCAL_ARCHIVE_ENABLED || collage.archiveBlob ? "" : "File arsip tidak dapat dibuat.",
      );
      setUploadStatus("idle");
      setUploadMessage("");
      clearQr();

      if (LOCAL_ARCHIVE_ENABLED && collage.archiveBlob) void saveArchive(collage.archiveBlob);

      if (collage.uploadBlob) {
        void uploadCollage(collage.uploadBlob);
      } else {
        setUploadStatus("error");
        setUploadMessage("Kolase terlalu besar untuk diunggah.");
        setQrMessage("Kode QR belum tersedia karena ukuran kolase melebihi batas upload.");
      }
      setStage("review");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Kolase tidak dapat dibuat.");
    } finally {
      setIsComposing(false);
    }
  }

  // ---- Capture flow ---------------------------------------------------------------------

  function capturePhoto() {
    const video = videoRef.current;
    if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      setErrorMessage("Preview kamera belum siap. Tunggu sebentar lalu coba lagi.");
      return;
    }

    const dataUrl = captureFrame(video);
    if (!dataUrl) {
      setErrorMessage("Foto belum dapat diambil. Periksa koneksi kamera lalu coba lagi.");
      return;
    }

    const nextPhotos = [...photosRef.current];
    nextPhotos[currentShotRef.current] = dataUrl;
    photosRef.current = nextPhotos;
    setPhotos(nextPhotos);
    setPreviewedPhoto(null);
    invalidateCollage();
    setIsRetakingShot(false);

    const nextEmptyShot = nextPhotos.findIndex((photo) => photo === null);
    const nextShot = nextEmptyShot === -1 ? 0 : nextEmptyShot;
    currentShotRef.current = nextShot;
    setCurrentShot(nextShot);
    setErrorMessage("");
    setStage("capture");

    if (nextPhotos.every((photo) => photo !== null)) void prepareDownload();
  }

  function startCountdown() {
    if (status !== "ready" || countdown !== null) return;

    let remaining = 3;
    setCountdown(remaining);
    const tick = () => {
      remaining -= 1;
      if (remaining > 0) {
        setCountdown(remaining);
        countdownTimerRef.current = window.setTimeout(tick, 1000);
        return;
      }

      setCountdown(0);
      countdownTimerRef.current = window.setTimeout(() => {
        capturePhoto();
        setCountdown(null);
        countdownTimerRef.current = null;
      }, 350);
    };

    countdownTimerRef.current = window.setTimeout(tick, 1000);
  }

  function chooseShot(index: number) {
    const isExistingPhoto = photosRef.current[index] !== null;
    setPreviewedPhoto(null);
    currentShotRef.current = index;
    setCurrentShot(index);
    setIsRetakingShot(isExistingPhoto);
    invalidateCollage();
  }

  function returnToCaptureStage() {
    setStatus("connecting");
    setErrorMessage("");
    setStage("capture");
  }

  /** "Sesi foto berikutnya" on the review screen; asks first if this collage is not online yet. */
  function startNextSession() {
    if (uploadStatus !== "ready") {
      const reason = uploadStatus === "uploading" ? "masih diunggah" : "belum tersimpan online";
      if (!window.confirm(`Foto ini ${reason}, jadi tamu belum bisa mengambilnya lewat QR. Tetap mulai sesi berikutnya?`)) {
        return;
      }
    }
    closeQrModal();
  }

  /** Ends the session: forgets all photos and starts again from shot 1. */
  function closeQrModal() {
    if (countdownTimerRef.current !== null) {
      window.clearTimeout(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }

    const empty = createEmptyShots();
    photosRef.current = empty;
    currentShotRef.current = 0;
    setPhotos(empty);
    setCurrentShot(0);
    setIsRetakingShot(false);
    setCountdown(null);
    invalidateCollage();
    setErrorMessage("");
    returnToCaptureStage();
    setIsQrModalOpen(false);
    setPreviewedPhoto(null);
  }

  // ---- Render ---------------------------------------------------------------------------

  const completedCount = photos.filter((photo) => photo !== null).length;
  const captureLabel =
    countdown !== null
      ? "Bersiap…"
      : isRetakingShot
        ? `Ambil ulang foto ${currentShot + 1}`
        : photos[currentShot]
          ? `Ulangi foto ${currentShot + 1}`
          : `Ambil foto ${currentShot + 1} dari ${slotCount}`;

  return (
    <main className="capture-shell">
      <header className="capture-topbar">
        {stage === "capture" ? (
          <Link className="back-link" href="/setup">← Pengaturan kamera</Link>
        ) : (
          <button className="capture-review-back" type="button" onClick={returnToCaptureStage}>
            ← Kembali ke foto
          </button>
        )}
        <button className="capture-review-back" type="button" onClick={openGuestDisplay}>
          Layar tamu ↗
        </button>
        <span className="setup-step">{stage === "capture" ? "PENGAMBILAN FOTO" : "PRATINJAU HASIL"}</span>
      </header>

      {stage === "capture" ? (
        <>
          <div className="capture-heading">
            <p className="section-kicker">STUDIO · SESI FOTO</p>
            <h1 className="setup-title">Masuk frame.</h1>
          </div>

          <section className="capture-layout capture-layout-shooting" aria-label="Pengambilan foto">
            <div className="capture-workspace">
              <div className="capture-live-panel">
                <div className="capture-live-toolbar">
                  <span>TAMPILAN KAMERA</span>
                  <span className={`capture-live-status${status === "ready" ? " is-ready" : ""}`}>
                    {status === "ready" ? "LIVE" : status === "connecting" ? "CONNECTING" : "OFFLINE"}
                  </span>
                </div>
                <div className="capture-live-screen">
                  <video
                    ref={videoRef}
                    className={`capture-video${mirrorPreview ? " is-mirrored" : ""}`}
                    autoPlay
                    muted
                    playsInline
                    aria-label="Preview kamera untuk pengambilan foto"
                  />
                  {status !== "ready" && (
                    <div className="capture-video-message">
                      <span>{status === "connecting" ? "Menyiapkan kamera…" : "Periksa pengaturan kamera."}</span>
                    </div>
                  )}
                  {countdown !== null && (
                    <div className="capture-countdown" key={countdown} aria-live="assertive">
                      {countdown === 0 ? "Siap!" : countdown}
                    </div>
                  )}
                  <div className="capture-shots" role="group" aria-label="Foto sesi">
                    {photos.map((photo, index) => (
                      <div className={`capture-shot${index === currentShot ? " is-current" : ""}`} key={index}>
                        <button
                          className="capture-shot-preview"
                          type="button"
                          onClick={() => {
                            if (photo) setPreviewedPhoto({ photo, index });
                            else chooseShot(index);
                          }}
                          aria-label={photo ? `Lihat foto ${index + 1} dan opsi ambil ulang` : `Pilih slot foto ${index + 1}`}
                          aria-pressed={currentShot === index}
                          disabled={status !== "ready" || countdown !== null || isComposing || uploadStatus === "uploading" || archiveStatus === "saving"}
                        >
                          {photo ? (
                            <span className="capture-shot-image" style={{ backgroundImage: `url("${photo}")` }} />
                          ) : (
                            <span className="capture-shot-empty">+</span>
                          )}
                          <span className="capture-shot-number">{String(index + 1).padStart(2, "0")}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="capture-controls">
                  <span className="capture-progress">{completedCount} dari {slotCount} foto</span>
                  {completedCount === slotCount && !isRetakingShot ? (
                    hasPreparedCollage ? (
                      <button
                        className="button button-secondary capture-action"
                        type="button"
                        onClick={() => setStage("review")}
                      >
                        Kembali ke pratinjau
                      </button>
                    ) : (
                      <button
                        className="button button-primary capture-action"
                        type="button"
                        onClick={() => void prepareDownload()}
                        disabled={isComposing || status !== "ready"}
                      >
                        {isComposing ? "Menyiapkan pratinjau…" : "Coba susun foto lagi"}
                      </button>
                    )
                  ) : (
                    <button
                      className="button button-primary capture-action"
                      type="button"
                      onClick={startCountdown}
                      disabled={status !== "ready" || countdown !== null}
                    >
                      {captureLabel}
                    </button>
                  )}
                  {status === "error" && (
                    <Link className="capture-setup-link" href="/setup">Kembali ke setup</Link>
                  )}
                </div>
              </div>
              {errorMessage && <p className="camera-error" role="alert">{errorMessage}</p>}
            </div>
          </section>
        </>
      ) : (
        <section className="capture-review-layout" aria-labelledby="capture-review-title">
          <div className="capture-review-art">
            <div
              className="capture-review-frame"
              style={{ aspectRatio: `${template.width} / ${template.height}` }}
            >
              {photos.map((photo, index) => (
                <div
                  className="capture-frame-slot"
                  key={index}
                  style={{
                    ...slotStyle(template.slots[index]),
                    ...(photo ? { backgroundImage: `url("${photo}")` } : {}),
                  }}
                />
              ))}
              {/* eslint-disable-next-line @next/next/no-img-element -- frames may come from Supabase Storage */}
              <img src={template.frameUrl} alt="Kolase foto dengan frame acara" />
            </div>
          </div>
          <div className="capture-review-panel">
            <p className="section-kicker">PRATINJAU HASIL</p>
            <h1 id="capture-review-title" className="setup-title">Sesi foto selesai.</h1>
            <p className="capture-review-note">{slotCount} jepretan siap dibagikan.</p>
            {archiveStatus === "error" && archiveMessage && (
              <p className="capture-archive-state is-error" role="alert">{archiveMessage}</p>
            )}
            {uploadMessage && (
              <p className={`capture-api-state is-${uploadStatus}`} role="status">{uploadMessage}</p>
            )}
            {uploadStatus === "uploading" && (
              <p className="capture-review-status" role="status">Menyiapkan kode QR…</p>
            )}
            {qrMessage && <p className="capture-qr-error" role="alert">{qrMessage}</p>}
            <div className="capture-review-actions">
              <button className="button button-primary capture-review-qr" type="button" onClick={showQrModal}>
                Bagikan lewat QR
              </button>
              <button className="button-secondary capture-review-next" type="button" onClick={startNextSession}>
                Sesi foto berikutnya →
              </button>
              <button className="capture-review-edit" type="button" onClick={returnToCaptureStage}>
                Ubah foto
              </button>
            </div>
          </div>
        </section>
      )}

      {isQrModalOpen && (
        <QrModal
          qrDataUrl={qrCodeDataUrl}
          expiresAt={qrExpiresAt}
          message={qrMessage}
          isGenerating={isGeneratingQr}
          isUploading={uploadStatus === "uploading"}
          canRetryUpload={uploadStatus === "error" && uploadBlob !== null}
          canRefresh={apiSharePath !== ""}
          onRetryUpload={() => uploadBlob && void uploadCollage(uploadBlob)}
          onRefresh={() => void generateQrCode(apiSharePath)}
          onClose={closeQrModal}
        />
      )}
      {previewedPhoto && (
        <PhotoPreviewModal
          photo={previewedPhoto.photo}
          index={previewedPhoto.index}
          onRetake={() => chooseShot(previewedPhoto.index)}
          onClose={() => setPreviewedPhoto(null)}
        />
      )}
    </main>
  );
}

/** Positions a review-preview slot with percentages taken from the template. */
function slotStyle(slot: PhotoTemplate["slots"][number]): CSSProperties {
  return {
    left: `${slot.cx * 100}%`,
    top: `${slot.cy * 100}%`,
    width: `${slot.w * 100}%`,
    height: `${slot.h * 100}%`,
    transform: `translate(-50%, -50%) rotate(${slot.rotation}deg)`,
  };
}
