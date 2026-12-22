import { NextResponse } from "next/server";
import { ForbiddenError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { customerSafety, trustCustomer } from "@/infra/crm/suspicion-sweep";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/customers/:id/trust → {released, safety}. ADMIN only: the team
 * vouches for this customer — the "suspeito" mark goes, the quarantined files
 * (sent through the site by a suspect lead) come back to every screen, and
 * the sweep never marks them again. Those files may be malicious: whoever
 * releases them decided they are not.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  if (staff.role !== "ADMIN") throw new ForbiddenError("Só o administrador libera um cliente suspeito.");
  const { id } = await params;
  await container.customers.getById(id); // 404
  const released = await trustCustomer(id, staff.id);
  return NextResponse.json({ released, safety: await customerSafety(id) });
});
