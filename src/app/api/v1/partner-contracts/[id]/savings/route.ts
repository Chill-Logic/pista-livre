import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { createSavingsEntry, loadPartnerSavings, toSavingsDto } from "@/infra/partners/partner-savings-source";
import { requirePartnerStaff } from "../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/partner-contracts/:id/savings → the partner's box (gestão only):
 * {received, paid, owed, saved, toSave, overSaved, totalSeparated, movements[]}
 * — movements newest first: SEPARATED {amount, notes} or PAYOUT {amount,
 * fromBox, fromCash}, each with the box `balance` after it.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const contract = await container.partners.getContract(id);
  return NextResponse.json(toSavingsDto(await loadPartnerSavings(contract)));
});

const body = z.object({
  amount: z.coerce.number().positive("Informe o valor separado"),
  savedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida"),
  notes: z.string().max(500).nullish(),
});

/**
 * POST /api/v1/partner-contracts/:id/savings {amount, savedAt: "AAAA-MM-DD",
 * notes?} → 201 the box after it. RECORDS money set apart outside the system.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const staff = await requirePartnerStaff(req);
  const { id } = await params;
  const input = body.parse(await readJsonBody(req));
  const contract = await container.partners.getContract(id);
  await createSavingsEntry(contract, { amount: input.amount, savedAt: input.savedAt, notes: input.notes ?? null }, staff.id);
  return NextResponse.json(toSavingsDto(await loadPartnerSavings(contract)), { status: 201 });
});
