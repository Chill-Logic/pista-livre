import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * POST /api/v1/reimbursements/:id/paid {paidAt (YYYY-MM-DD), paidAmount, note?}
 * → {id, status, paidAt, paidAmount, paidNote, reviewedAt}. Records a refund
 * paid OUTSIDE the system (pix sent in Asaas/the bank by hand): no money moves
 * here. Approved first (POST /:id/approve) or a failed legacy transfer (else 409). The receipt goes as a document:
 * POST /documents ownerType=REIMBURSEMENT.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const paidAt = typeof body.paidAt === "string" ? body.paidAt.trim() : "";
    if (!ISO_DATE.test(paidAt)) {
      throw new ValidationError("Dados inválidos", {
        paidAt: "Informe a data do pagamento",
      });
    }
    const r = await container.reimbursements.markPaid(id, staff.id, {
      paidAt: new Date(paidAt), // midnight UTC: calendar date
      paidAmount:
        typeof body.paidAmount === "string" ? Number(body.paidAmount) : (body.paidAmount as number),
      note: typeof body.note === "string" ? body.note : null,
    });
    return NextResponse.json({
      id: r.id,
      status: r.status,
      paidAt: r.paidAt,
      paidAmount: r.paidAmount,
      paidNote: r.paidNote,
      reviewedAt: r.reviewedAt,
    });
  },
);
