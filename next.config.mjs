// Plain JavaScript on purpose: Node loads it directly. A next.config.ts must first be compiled by SWC,
// which fails on hosts with an old glibc (Hostinger), where only the WASM fallback of SWC is available.

/** @type {import("next").NextConfig} */
const nextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  devIndicators: false,
  // `npm run dev` from other devices on the LAN (phone, tablet): open http://192.168.x.x:3000.
  // Dev only; production ignores this.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*"],
};

export default nextConfig;
