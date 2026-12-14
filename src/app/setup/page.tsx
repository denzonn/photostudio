import Link from "next/link";
import KioskGate from "@/features/kiosk/kiosk-gate";
import CameraSetup from "@/features/setup/camera-setup";

export default function SetupPage() {
  return (
    <main className="setup-shell">
      <header className="setup-topbar">
        <Link className="back-link" href="/">← Kembali</Link>
        <span className="setup-step">PENGATURAN KAMERA</span>
      </header>
      <h1 className="setup-title">Siapkan kamera.</h1>
      <p className="setup-intro">
        Pilih kamera, periksa tampilannya, lalu mulai sesi foto.
      </p>
      <KioskGate>
        <CameraSetup />
      </KioskGate>
      <p className="setup-footnote">
        Foto mentah hanya tersimpan di memori selama sesi.
      </p>
    </main>
  );
}
