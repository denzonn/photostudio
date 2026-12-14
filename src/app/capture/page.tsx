import KioskGate from "@/features/kiosk/kiosk-gate";
import CaptureBooth from "@/features/booth/capture-booth";

export default function CapturePage() {
  return (
    <KioskGate>
      <CaptureBooth />
    </KioskGate>
  );
}
