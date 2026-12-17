import type { Metadata } from "next";
import "./preflight.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Photobooth Studio",
  description: "Ambil tiga foto, pilih momen terbaik, lalu bagikan dengan mudah.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
