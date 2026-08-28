import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // We run behind a custom Node server (server.ts) so Socket.io can live in the
  // same process as Next. A custom server is incompatible with `output:
  // standalone`, so we ship the regular build and boot it with `tsx server.ts`.
  serverExternalPackages: ["@prisma/client", "bcryptjs", "pdf-lib"],
};

export default nextConfig;
