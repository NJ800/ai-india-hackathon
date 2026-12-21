import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // PGlite loads its WASM/data files from its own package dir at runtime; don't bundle it.
  serverExternalPackages: ["@electric-sql/pglite"],
};

export default nextConfig;
