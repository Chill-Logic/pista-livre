import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requireAdmin } from "../ai-admin";

export const OPTIONS = preflight;

/**
 * GET /api/v1/ai/permissions → {tools[{name, title, description, kind, channels}],
 * roles{ADMIN[], AGENT[]}, users[{id, name, role, allow[], deny[], effective[]}]}.
 * ADMIN only.
 */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req);
  return NextResponse.json(await container.aiPermissions.overview());
});
