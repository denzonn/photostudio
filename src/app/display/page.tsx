import GuestDisplay from "@/features/display/guest-display";

export const metadata = { title: "Layar tamu", robots: { index: false } };

/** Guest monitor. Open it from /capture ("Layar tamu ↗") in the same browser, then click for full screen. */
export default function DisplayPage() {
  return <GuestDisplay />;
}
