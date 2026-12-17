// Plain JavaScript on purpose: Node loads it directly. A next.config.ts must first be compiled by SWC,
// which fails on hosts with an old glibc (Hostinger), where only the WASM fallback of SWC is available.

/** @type {import("next").NextConfig} */
const nextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  devIndicators: false,
};

export default nextConfig;
