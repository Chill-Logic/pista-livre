import { NextResponse } from "next/server";
import { prisma } from "@/infra/db/prisma";

/** Liveness + DB connectivity probe used by Railway healthchecks. */
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok" });
  } catch {
    return NextResponse.json({ status: "degraded" }, { status: 503 });
  }
}
