import GuestDisplay from "@/features/display/guest-display";
import KioskGate from "@/features/kiosk/kiosk-gate";

export const metadata = { title: "Layar tamu", robots: { index: false } };

/**
 * Guest monitor. Open on the device driving the monitor (this laptop, another laptop, a TV browser)
 * and enter the team's kiosk PIN: it then follows that team's /capture. Click for full screen.
 */
export default function DisplayPage() {
  return (
    <KioskGate label="PIN kiosk tim" submitText="Sambungkan layar tamu">
      <GuestDisplay />
    </KioskGate>
  );
}
