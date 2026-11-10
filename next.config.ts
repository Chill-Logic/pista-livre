import type { NextConfig } from "next";

// The staff and customer screens moved to the SPA (pistalivre-webapp), one
// domain per area. Old links (/gestao/..., /area-cliente/...) keep working:
// they go to the same path there, and the SPA takes it from there.
const SPA_GESTAO_URL =
  process.env.SPA_GESTAO_URL ?? "https://app.gestao.pistalivrelocacoes.com.br";
const SPA_CLIENTE_URL =
  process.env.SPA_CLIENTE_URL ?? "https://app.cliente.pistalivrelocacoes.com.br";
// The landing at "/" is the SPA's index.html (src/app/route.ts): its static
// files come from the same build.
const SPA_LANDING_URL = process.env.SPA_LANDING_URL ?? "https://pistalivre-webapp.vercel.app";

/** Files at the root of the SPA's build that its index.html and app ask for. */
const SPA_ROOT_FILES = [
  "/favicon.ico",
  "/favicon-256.png",
  "/apple-touch-icon-180x180.png",
  "/logo.webp",
  "/maskable-icon-512x512.png",
  "/manifest.webmanifest",
  "/manifest-:realm.webmanifest",
  "/pwa-:size.png",
];

const nextConfig: NextConfig = {
  // We run behind a custom Node server (server.ts) so Socket.io can live in the
  // same process as Next. A custom server is incompatible with `output:
  // standalone`, so we ship the regular build and boot it with `tsx server.ts`.
  serverExternalPackages: ["@prisma/client", "bcryptjs", "pdf-lib"],
  experimental: {
    // Server Actions default to a 1MB body; the public forms (questionário,
    // quero-alugar) may carry files, so allow headroom.
    serverActions: { bodySizeLimit: "64mb" },
  },
  async rewrites() {
    // After the app's own routes and files: /api, /l, the webhooks and the
    // Next public files are never shadowed. No /sw.js: the landing does not
    // register a service worker.
    return [
      { source: "/assets/:path*", destination: `${SPA_LANDING_URL}/assets/:path*` },
      ...SPA_ROOT_FILES.map((source) => ({ source, destination: `${SPA_LANDING_URL}${source}` })),
    ];
  },
  async redirects() {
    return [
      { source: "/gestao", destination: `${SPA_GESTAO_URL}/gestao`, permanent: false },
      {
        source: "/gestao/:path*",
        destination: `${SPA_GESTAO_URL}/gestao/:path*`,
        permanent: false,
      },
      {
        source: "/area-cliente",
        destination: `${SPA_CLIENTE_URL}/area-cliente`,
        permanent: false,
      },
      {
        source: "/area-cliente/:path*",
        destination: `${SPA_CLIENTE_URL}/area-cliente/:path*`,
        permanent: false,
      },
      // The public lead capture and questionnaire moved too (the query, with
      // the UTMs and the `ref`, goes along).
      { source: "/quero-alugar", destination: `${SPA_CLIENTE_URL}/quero-alugar`, permanent: false },
      { source: "/questionario", destination: `${SPA_CLIENTE_URL}/questionario`, permanent: false },
      {
        source: "/questionario/:token",
        destination: `${SPA_CLIENTE_URL}/questionario/:token`,
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
