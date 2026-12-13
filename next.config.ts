import type { NextConfig } from "next";

// Hosts from ALLOWED_HOSTS (e.g. *.trycloudflare.com) may also load dev-only assets.
const allowedDevOrigins = (process.env.ALLOWED_HOSTS || "")
  .split(",")
  .map((entry) => entry.trim())
  .filter(Boolean)

const nextConfig: NextConfig = {
  allowedDevOrigins,
  devIndicators: false,
  cacheComponents: true,
  partialPrefetching: true,
  serverExternalPackages: ["@prisma/client", "prisma", "googleapis"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
