import Link from "next/link";
import type { ReactNode } from "react";
import KioskGate from "@/features/kiosk/kiosk-gate";
import MasterShell from "@/features/master/master-shell";

export default function MasterLayout({ children }: { children: ReactNode }) {
  return (
    <main className="setup-shell">
      <header className="setup-topbar">
        <Link className="back-link" href="/">← Kembali</Link>
        <span className="setup-step">MASTER</span>
      </header>
      <KioskGate endpoint="/api/admin/session" label="PIN admin" submitText="Masuk master">
        <MasterShell>{children}</MasterShell>
      </KioskGate>
    </main>
  );
}
