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
    // The middleware guards /area-cliente + /gestao, so every Server Action POST
    // passes through it — and the middleware buffers the cloned request body with
    // its OWN limit (default 10MB), separate from serverActions.bodySizeLimit.
    // A full inspection (several photos in one submit) blows past 10MB and the
    // action receives a truncated body. Match it to the Server Action limit.
    // (Renamed to proxyClientMaxBodySize in Next 16.)
    middlewareClientMaxBodySize: "64mb",
  },
};

export default nextConfig;
