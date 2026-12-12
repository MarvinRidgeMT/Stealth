import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@motorprint/core"],
  // "Regenerate with AI" can take up to ~2 minutes (3 verified attempts); the /api proxy must not cut it off.
  experimental: { proxyTimeout: 150_000 },
  // Camera exam pages need no special headers; video never leaves the device.
  // The browser calls /api/* on this same origin; Next forwards it to the FastAPI backend.
  async rewrites() {
    const backend = (process.env.BACKEND_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};

export default nextConfig;
