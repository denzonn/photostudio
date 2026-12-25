"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import EventPicker from "./event-picker";
import { CAMERA_STORAGE_KEY, MIRROR_STORAGE_KEY } from "@/lib/client/storage-keys";

type CameraStatus = "idle" | "connecting" | "ready" | "error";
type CameraDevice = Pick<MediaDeviceInfo, "deviceId" | "label">;

export default function CameraSetup() {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const connectIdRef = useRef(0);
  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [status, setStatus] = useState<CameraStatus>("idle");
  const [mirrorPreview, setMirrorPreview] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [isOpeningBooth, setIsOpeningBooth] = useState(false);

  // Sync mirror preference after mount to keep server and client HTML identical.
  useEffect(() => {
    const storedMirror = window.localStorage.getItem(MIRROR_STORAGE_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (storedMirror === "false") setMirrorPreview(false);
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      setErrorMessage("Browser ini tidak mendukung pemilihan kamera. Gunakan Chrome atau Edge terbaru.");
      return;
    }

    const cameras = (await navigator.mediaDevices.enumerateDevices())
      .filter((device) => device.kind === "videoinput")
      .map(({ deviceId, label }) => ({ deviceId, label }));
    setDevices(cameras);

    const storedId = window.localStorage.getItem(CAMERA_STORAGE_KEY);
    setSelectedId((current) => {
      if (current && cameras.some((device) => device.deviceId === current)) return current;
      if (storedId && cameras.some((device) => device.deviceId === storedId)) return storedId;
      return cameras[0]?.deviceId ?? "";
    });
  }, []);

  /** Also cancels a connect still waiting for the camera (see connectIdRef). */
  const stopCurrentStream = useCallback(() => {
    connectIdRef.current += 1;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const connectCamera = useCallback(async (deviceId?: string) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("error");
      setErrorMessage("Akses kamera tidak tersedia. Buka aplikasi melalui HTTPS atau localhost.");
      return;
    }

    setStatus("connecting");
    setErrorMessage("");
    setIsOpeningBooth(false);
    stopCurrentStream();
    const connectId = connectIdRef.current;

    const device = deviceId ? { deviceId: { exact: deviceId } } : {};
    const videoConstraints: MediaTrackConstraints[] = [
      { ...device, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
      { ...device, width: { ideal: 1280 }, height: { ideal: 720 } },
      device,
    ];

    let stream: MediaStream | undefined;
    let lastError: unknown;
    for (const video of videoConstraints) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
        break;
      } catch (error) {
        lastError = error;
        // Asking again right after a refusal makes the browser block the camera for good.
        if (error instanceof DOMException && error.name === "NotAllowedError") break;
      }
    }

    if (connectId !== connectIdRef.current) {
      stream?.getTracks().forEach((item) => item.stop());
      return;
    }

    if (!stream) {
      setStatus("error");
      const name = lastError instanceof DOMException ? lastError.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setErrorMessage("Izin kamera belum diberikan. Izinkan kamera melalui ikon gembok di address bar, lalu coba lagi.");
      } else if (name === "NotFoundError" || name === "OverconstrainedError") {
        setErrorMessage("Kamera tidak ditemukan. Periksa kabel atau pilih perangkat kamera lain.");
      } else if (name === "NotReadableError") {
        setErrorMessage("Kamera sedang digunakan aplikasi lain. Tutup Zoom, OBS, atau aplikasi kamera, lalu coba lagi.");
      } else {
        setErrorMessage("Kamera belum dapat dibuka. Periksa perangkat dan izin browser, lalu coba kembali.");
      }
      return;
    }

    streamRef.current = stream;
    const track = stream.getVideoTracks()[0];
    track.addEventListener("ended", () => {
      if (streamRef.current === stream) {
        setStatus("error");
        setErrorMessage("Koneksi kamera terputus. Sambungkan kembali perangkat untuk melanjutkan.");
      }
    });

    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      try {
        await videoRef.current.play();
      } catch {
        if (connectId !== connectIdRef.current) return;
        setStatus("error");
        setErrorMessage("Preview kamera tidak dapat diputar. Coba muat ulang halaman setup.");
        return;
      }
    }

    if (connectId !== connectIdRef.current) return;
    const actualDeviceId = track.getSettings().deviceId;
    if (actualDeviceId) setSelectedId(actualDeviceId);
    setStatus("ready");
    await refreshDevices();
  }, [refreshDevices, stopCurrentStream]);

  useEffect(() => {
    void Promise.resolve().then(refreshDevices);
    const handleDeviceChange = () => void refreshDevices();
    navigator.mediaDevices?.addEventListener("devicechange", handleDeviceChange);

    return () => {
      navigator.mediaDevices?.removeEventListener("devicechange", handleDeviceChange);
      stopCurrentStream();
      // Next.js keeps this page's state while it is hidden; coming back must not claim a live camera.
      setStatus("idle");
      setErrorMessage("");
      setIsOpeningBooth(false);
    };
  }, [refreshDevices, stopCurrentStream]);

  function saveCamera() {
    if (status !== "ready" || !selectedId) return;
    window.localStorage.setItem(CAMERA_STORAGE_KEY, selectedId);
    setIsOpeningBooth(true);
    router.push("/capture");
  }

  const selectedCamera = devices.find((device) => device.deviceId === selectedId);
  const statusText = status === "ready"
    ? "Kamera aktif"
    : status === "connecting"
      ? "Menghubungkan kamera"
      : status === "error"
        ? "Periksa kamera"
        : "Belum terhubung";

  return (
    <section className="camera-layout" aria-label="Pengaturan kamera">
      <div className="camera-controls">
        <EventPicker />
        <p className="section-kicker">KAMERA</p>
        <div className="camera-state" role="status" aria-live="polite">
          <span className={`camera-state-dot${status === "ready" ? " is-ready" : ""}`} />
          <span>{statusText}</span>
        </div>

        <label className="field-label" htmlFor="camera-device">Pilih kamera</label>
        <select
          className="camera-select"
          id="camera-device"
          value={selectedId}
          onChange={(event) => {
            setSelectedId(event.target.value);
            setIsOpeningBooth(false);
            if (status === "ready") void connectCamera(event.target.value);
          }}
          disabled={status === "connecting"}
        >
          {devices.length === 0 && <option value="">Kamera belum terdeteksi</option>}
          {devices.map((device, index) => (
            <option key={device.deviceId} value={device.deviceId}>
              {device.label || `Kamera ${index + 1}`}
            </option>
          ))}
        </select>
        <p className="camera-help">
          Kamera DSLR dapat muncul dengan nama perangkat video USB.
        </p>

        <div className="camera-actions">
          <button
            className="button-secondary"
            type="button"
            onClick={() => void connectCamera(selectedId || undefined)}
            disabled={status === "connecting"}
          >
            {status === "connecting" ? "Menghubungkan…" : status === "ready" ? "Sambungkan ulang" : "Hubungkan kamera"}
          </button>
          <button
            className="button-secondary"
            type="button"
            onClick={saveCamera}
            disabled={status !== "ready" || isOpeningBooth}
          >
            {isOpeningBooth ? "Membuka sesi foto…" : "Kunci & mulai sesi"}
          </button>
        </div>

        <label className="mirror-toggle">
          <input
            type="checkbox"
            checked={mirrorPreview}
            onChange={(event) => {
              const checked = event.target.checked;
              setMirrorPreview(checked);
              window.localStorage.setItem(MIRROR_STORAGE_KEY, String(checked));
            }}
          />
          Balik tampilan saja
        </label>

        {selectedCamera?.label && (
          <p className="camera-help">Perangkat terpilih: {selectedCamera.label}</p>
        )}
        {errorMessage && <p className="camera-error" role="alert">{errorMessage}</p>}
      </div>

      <div className="camera-preview-panel">
        <div className="preview-toolbar">
          <span>TAMPILAN KAMERA</span>
          <span>{status === "ready" ? "LANGSUNG" : "MENUNGGU"}</span>
        </div>
        <div className="preview-screen">
          <video
            ref={videoRef}
            className={`camera-video${mirrorPreview ? " is-mirrored" : ""}`}
            autoPlay
            muted
            playsInline
            hidden={status !== "ready"}
            aria-label="Preview langsung kamera"
          />
          {status !== "ready" && (
            <div className="preview-empty">
              <span className="preview-lens" aria-hidden="true">◎</span>
              <strong>Kamera belum siap</strong>
              <p>Hubungkan kamera untuk melihat tampilannya.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
