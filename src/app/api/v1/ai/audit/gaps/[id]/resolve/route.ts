import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requireAdmin } from "../../../../ai-admin";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/ai/audit/gaps/:id/resolve {note?} → 204: marks the reported
 * question as handled (built, granted, or not to do). ADMIN only.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const admin = await requireAdmin(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as { note?: unknown };
  const note = typeof body.note === "string" ? body.note.slice(0, 500) : null;
  await container.aiPermissions.setGapResolved(id, true, admin.id, note);
  return new NextResponse(null, { status: 204 });
});

/** DELETE /api/v1/ai/audit/gaps/:id/resolve → 204: reopens it. ADMIN only. */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  const admin = await requireAdmin(req);
  const { id } = await params;
  await container.aiPermissions.setGapResolved(id, false, admin.id);
  return new NextResponse(null, { status: 204 });
});
