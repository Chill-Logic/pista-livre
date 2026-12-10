import { withSignatures } from "@/app/api/v1/document-dto";
import { readJsonBody } from "@/lib/read-json-body";
import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { debtDetailDto } from "../debt-detail";
import { readDebtBody } from "../debt-write";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/debts/:id → the debt + plan of installments + payments (each with
 * its receipts) + the debt's documents + vehicle ref + who registered it.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  return NextResponse.json(await withSignatures(await debtDetailDto(id))); // 404 if missing
});

/**
 * PUT /api/v1/debts/:id — same body as POST (replaces; `lenders` too) → detail.
 * Lowering the total below what's already paid → 422; changing the lender keeps
 * the payments.
 */
export const PUT = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  await container.debts.update(id, readDebtBody(await readJsonBody(req)));
  return NextResponse.json(await withSignatures(await debtDetailDto(id)));
});

/**
 * DELETE /api/v1/debts/:id → 204. Takes its payments (cascade) and every
 * attachment — the debt's and each payment's — so nothing is orphaned.
 */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const debt = await container.debts.getById(id); // 404
  for (const payment of debt.payments) {
    await container.documents.deleteByOwner("DEBT_PAYMENT", payment.id);
  }
  await container.documents.deleteByOwner("DEBT", id);
  await container.debts.delete(id);
  return new Response(null, { status: 204 });
});
