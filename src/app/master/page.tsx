import Link from "next/link";
import KioskGate from "@/features/kiosk/kiosk-gate";
import TemplateMaster from "@/features/master/template-master";

export default function MasterPage() {
  return (
    <main className="setup-shell">
      <header className="setup-topbar">
        <Link className="back-link" href="/">← Kembali</Link>
        <span className="setup-step">MASTER TEMPLATE</span>
      </header>
      <h1 className="setup-title">Kelola template.</h1>
      <p className="setup-intro">
        Upload frame PNG, atur posisi setiap foto, lalu pilih template di halaman setup.
      </p>
      <KioskGate endpoint="/api/admin/session" label="PIN admin" submitText="Masuk master">
        <TemplateMaster />
      </KioskGate>
    </main>
  );
}
