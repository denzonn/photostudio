import Link from "next/link";
import KioskGate from "@/features/kiosk/kiosk-gate";
import MasterHome from "@/features/master/master-home";

export default function MasterPage() {
  return (
    <main className="setup-shell">
      <header className="setup-topbar">
        <Link className="back-link" href="/">← Kembali</Link>
        <span className="setup-step">MASTER</span>
      </header>
      <h1 className="setup-title">Kelola event & template.</h1>
      <p className="setup-intro">
        Buat event, pilih templatenya, lalu bagikan link galeri ke tamu. Template baru diupload di bagian bawah.
      </p>
      <KioskGate endpoint="/api/admin/session" label="PIN admin" submitText="Masuk master">
        <MasterHome />
      </KioskGate>
    </main>
  );
}
