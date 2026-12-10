import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { ValidationError } from "@/core/shared/errors";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { optIsoDate, readJson } from "@/app/api/v1/charges/charge-write";
import { additionalDriversView } from "@/lib/additional-drivers-view";

export const OPTIONS = preflight;

/** GET /api/v1/rentals/:id/additional-drivers → os condutores adicionais (devedores solidários). */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  return NextResponse.json(await additionalDriversView(id));
});

/**
 * POST /api/v1/rentals/:id/additional-drivers {customerId, startsAt?, feeAmount?}
 * → a lista. Inclui um cliente (pré-cadastro ou cliente de verdade) como condutor
 * adicional e devedor solidário. Não se remove. A taxa (padrão R$ 50) entra uma
 * vez, na próxima cobrança de aluguel emitida.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const body = await readJson(req);
  const customerId = typeof body.customerId === "string" ? body.customerId.trim() : "";
  if (!customerId) throw new ValidationError("Escolha o cliente que será condutor adicional", { customerId: "Obrigatório" });
  let feeAmount: number | null = null;
  if (body.feeAmount != null && body.feeAmount !== "") {
    const n = typeof body.feeAmount === "string" ? Number(body.feeAmount.replace(",", ".")) : Number(body.feeAmount);
    if (!Number.isFinite(n) || n < 0) throw new ValidationError("Taxa inválida", { feeAmount: "Informe um valor (0 = sem taxa)" });
    feeAmount = n;
  }
  const { warning } = await container.additionalDrivers.add(
    id,
    { customerId, startsAt: optIsoDate(body.startsAt, "startsAt"), feeAmount },
    staff.id,
  );
  // Body stays the list (older webapps); the warning rides a header.
  return NextResponse.json(await additionalDriversView(id), {
    status: 201,
    headers: warning ? { "X-Warning": encodeURIComponent(warning) } : undefined,
  });
});
