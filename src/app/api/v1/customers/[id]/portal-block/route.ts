import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { customerSafety } from "@/infra/crm/suspicion-sweep";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readJsonBody } from "@/lib/read-json-body";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/customers/:id/portal-block {reason?} → {safety}. Suspends the
 * customer's portal access (on top of the "only with a rental" rule): open
 * sessions fall at once (the Bearer version is bumped) and the login answers
 * that the access is suspended. Nothing else about the customer changes.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  await container.customers.getById(id); // 404
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  await prisma.customer.update({
    where: { id },
    data: {
      portalBlockedAt: new Date(),
      portalBlockedReason: typeof body.reason === "string" ? body.reason.trim().slice(0, 300) || null : null,
      portalBlockedByUserId: staff.id,
      tokenVersion: { increment: 1 },
    },
  });
  return NextResponse.json({ safety: await customerSafety(id) });
});

/** DELETE /api/v1/customers/:id/portal-block → {safety}: lifts the suspension. */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  await container.customers.getById(id); // 404
  await prisma.customer.update({
    where: { id },
    data: { portalBlockedAt: null, portalBlockedReason: null, portalBlockedByUserId: null },
  });
  return NextResponse.json({ safety: await customerSafety(id) });
});
