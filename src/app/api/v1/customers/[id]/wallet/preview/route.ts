import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import type { PixKeyType } from "@/core/reimbursements/reimbursement.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { assertStaffDictBudget } from "../wallet-dto";

export const OPTIONS = preflight;

/** POST /api/v1/customers/:id/wallet/preview {pixKeyType, pixKey} → {ownerName, bank, ownerDocument} (not found → 422 `fields.pixKey`). */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    await container.customers.getById(id); // 404
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    assertStaffDictBudget(staff.id);
    const owner = await container.wallet.previewPixKey(
      String(body.pixKeyType ?? "") as PixKeyType,
      String(body.pixKey ?? ""),
    );
    if (!owner) {
      const m = "Não encontramos essa chave. Confira o tipo e o número.";
      throw new ValidationError(m, { pixKey: m });
    }
    return NextResponse.json({
      ownerName: owner.ownerName,
      bank: owner.bank ?? null,
      ownerDocument: owner.ownerDocument ?? null,
    });
  },
);
