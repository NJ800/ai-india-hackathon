import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // PGlite loads its WASM/data files from its own package dir at runtime; don't bundle it.
  serverExternalPackages: ["@electric-sql/pglite"],
  images: {
    // Only our own photos are optimised, never arbitrary paths or query strings.
    localPatterns: [{ pathname: "/images/**", search: "" }],
    formats: ["image/avif", "image/webp"],
    qualities: [75],
  },
};

export default nextConfig;
