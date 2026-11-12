import { NextResponse } from "next/server";
import { prisma } from "@/infra/db/prisma";
import pkg from "../../../../package.json";

/** When this process started: tells a fresh deploy from an old one. */
const STARTED_AT = new Date().toISOString();

/**
 * The commit this server runs: Railway gives it at runtime
 * (RAILWAY_GIT_COMMIT_SHA); other hosts can set GIT_COMMIT_SHA.
 */
const COMMIT =
  process.env.RAILWAY_GIT_COMMIT_SHA ?? process.env.GIT_COMMIT_SHA ?? process.env.SOURCE_COMMIT ?? null;

/**
 * GET /api/health → {status, appVersion, commit, startedAt}. Liveness + DB connectivity
 * probe used by Railway healthchecks — and the way to know a deploy is live
 * (`appVersion` = package.json, major.minor.patch bumped on each release;
 * `commit` = the short sha of the code running).
 */
export async function GET() {
  const version = { appVersion: pkg.version, commit: COMMIT ? COMMIT.slice(0, 7) : "desconhecido", startedAt: STARTED_AT };
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok", ...version }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ status: "degraded", ...version }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
