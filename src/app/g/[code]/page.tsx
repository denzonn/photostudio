import type { Metadata } from "next";
import { Suspense } from "react";
import EventGallery from "@/features/gallery/event-gallery";

export const metadata: Metadata = {
  title: "Galeri foto",
  robots: { index: false, follow: false },
};

// cacheComponents: reading the URL param (useParams) must sit inside a Suspense boundary.
export default function GalleryPage() {
  return (
    <Suspense fallback={<main className="gallery-shell"><p className="kiosk-gate-status">Memuat galeri…</p></main>}>
      <EventGallery />
    </Suspense>
  );
}
