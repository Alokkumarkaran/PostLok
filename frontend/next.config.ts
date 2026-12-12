import path from "node:path";
import type { NextConfig } from "next";

const backendOrigin = (
  process.env.BACKEND_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  ""
)
  .trim()
  .replace(/\/+$/, "");

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname),
  ...(process.env.BUILD_STANDALONE === "1" ? { output: "standalone" } : {}),
  images: {
    unoptimized: true,
  },
  async rewrites() {
    if (!backendOrigin) return [];
    return [
      {
        source: "/api/:path*",
        destination: `${backendOrigin}/api/:path*`,
      },
      {
        source: "/generated/:path*",
        destination: `${backendOrigin}/generated/:path*`,
      },
    ];
  },
};

export default nextConfig;
