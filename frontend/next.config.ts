import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@motorprint/core"],
  // Camera exam pages need no special headers; video never leaves the device.
};

export default nextConfig;
