import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { deleteSavingsEntry, loadPartnerSavings, toSavingsDto } from "@/infra/partners/partner-savings-source";
import { requirePartnerStaff } from "../../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string; entryId: string }> };

/** DELETE /api/v1/partner-contracts/:id/savings/:entryId → the box after it (a separation launched by mistake). */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id, entryId } = await params;
  const contract = await container.partners.getContract(id);
  await deleteSavingsEntry(id, entryId);
  return NextResponse.json(toSavingsDto(await loadPartnerSavings(contract)));
});
