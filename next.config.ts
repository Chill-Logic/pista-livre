import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // We run behind a custom Node server (server.ts) so Socket.io can live in the
  // same process as Next. A custom server is incompatible with `output:
  // standalone`, so we ship the regular build and boot it with `tsx server.ts`.
  serverExternalPackages: ["@prisma/client", "bcryptjs", "pdf-lib"],
  experimental: {
    // Server Actions default to a 1MB body; document/photo uploads go one file
    // per request (max 15MB each — see MAX_DOCUMENT_BYTES), so allow headroom.
    // Larger to fit a full inspection (several photos) in one submit.
    serverActions: { bodySizeLimit: "64mb" },
  },
};

export default nextConfig;
