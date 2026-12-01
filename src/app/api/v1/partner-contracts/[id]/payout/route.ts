import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { ValidationError } from "@/core/shared/errors";
import { calendarPartsInBrasilia } from "@/core/shared/date";
import { partnerPayoutDto } from "@/lib/partner-payout-dto";
import { loadPartnerPayout } from "@/infra/partners/partner-payout-source";
import { requirePartnerStaff } from "../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/partner-contracts/:id/payout?year=2026&month=11 → the payout
 * statement of that calendar month ("Calcular repasse"): per vehicle, the
 * rentals' paid days (late ones in the month the money arrived), the value,
 * the company's fee, the maintenance off the payout, the balance carried
 * from earlier months and the total; plus `rule`, `warnings` and
 * `summaryText` (to copy). Any contract status (a draft is a simulation over
 * real data). Default: the current month in Brasília. Nothing is saved — the
 * payout itself is made outside the system.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const url = new URL(req.url);
  const now = calendarPartsInBrasilia();
  const year = Number(url.searchParams.get("year") ?? now.year);
  const month = Number(url.searchParams.get("month") ?? now.month);
  if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new ValidationError("Ano inválido");
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new ValidationError("Mês inválido");
  const contract = await container.partners.getContract(id);
  const partner = await container.partners.getById(contract.partnerId);
  const statement = await loadPartnerPayout(contract, year, month);
  return NextResponse.json(partnerPayoutDto(statement, { code: contract.code, partnerName: partner.name }));
});
