import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { buildChargeDescription } from "@/lib/charge-description";
import { paymentPurposeLabel } from "@/lib/labels";
import { idempotent } from "@/lib/api-idempotency";
import { isDuplicateRentCharge } from "@/core/shared/errors";
import {
  ApiError,
  apiErrorResponse,
  apiRoute,
  preflight,
  requireBearerStaff,
} from "@/lib/api-v1";
import { chargeDtoById, chargeDtos } from "@/app/api/v1/charges/charge-dto";
import {
  isoDate,
  method,
  money,
  optIsoDate,
  optText,
  percent,
  purpose as readPurpose,
  readJson,
} from "@/app/api/v1/charges/charge-write";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/charges → the rental's charges (read-only), open ones
 * first by due date, then settled newest first — the same order as the gestão.
 * Item = the charge DTO (`charge-dto.ts`), with `amounts` computed here.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.rentals.getById(id); // 404 if missing
    const charges = await container.billing.listChargesByRental(id);
    return NextResponse.json({ items: await chargeDtos(charges) });
  },
);

/**
 * POST /api/v1/rentals/:id/charges {purpose, method (PIX|BOLETO), amount,
 * dueDate, finePercent?, interestPercent?, referenceDate? (RENT only),
 * description? (OTHER only), channel? (asaas|manual), confirmDuplicate?}
 * → 201 charge DTO. Idempotency-Key. The description is the standard one (not
 * editable) except for OTHER. RENT on a day that already has one → 409
 * DUPLICATE_RENT: resend with `confirmDuplicate: true` ("Emitir mesmo assim").
 * Asaas refusing/down → 502 PROVIDER_ERROR (nothing saved).
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    return idempotent(req, staff.id, async () => {
      const body = await readJson(req);
      const rental = await container.rentals.getById(id); // 404
      const p = readPurpose(body.purpose);
      const amount = money(body.amount, "amount");
      const dueDate = isoDate(body.dueDate, "dueDate", "Informe o vencimento");
      const referenceDate = p === "RENT" ? optIsoDate(body.referenceDate, "referenceDate") : null;
      const channel = body.channel === "manual" ? "manual" : "asaas";

      if (p === "RENT" && body.confirmDuplicate !== true) {
        const day = referenceDate ?? dueDate;
        if (await container.billing.hasRentChargeOn(id, new Date(`${day}T00:00:00Z`))) {
          const [y, m, d] = day.split("-");
          throw new ApiError(
            "DUPLICATE_RENT",
            409,
            `Já existe cobrança de aluguel para ${d}/${m}/${y}. Se esta é de outro dia, informe em "Referente a".`,
          );
        }
      }

      const description =
        p === "OTHER"
          ? (optText(body.description) ?? paymentPurposeLabel("OTHER"))
          : buildChargeDescription({
              purpose: p,
              ratePeriod: rental.ratePeriod,
              vehicle: rental.vehicle,
              code: rental.code,
            });

      const payment = await container.billing
        .createCharge({
          rentalId: id,
          customerId: rental.customer.id,
          method: method(body.method),
          amount,
          dueDate,
          purpose: p,
          description,
          referenceDate,
          channel,
          finePercent: percent(body.finePercent, "finePercent"),
          interestPercent: percent(body.interestPercent, "interestPercent"),
          // Link de pagamento com cartão (juros do pagador): desligado por padrão.
          acceptsCard: body.acceptsCard === true,
          cardInstallments: body.cardInstallments === true,
          cardPassFees: body.cardPassFees !== false,
          cardPassInstallmentFee: body.cardPassInstallmentFee !== false,
          cardPassAnticipation: body.cardPassAnticipation === true,
          // "Emitir mesmo assim": a second charge for a day that has one.
          allowSameDay: p === "RENT" && body.confirmDuplicate === true,
        })
        .catch((error: unknown) => {
          // Lost the race to another emission of the same day (the database
          // holds one series charge per day): the same 409 as the check above.
          if (isDuplicateRentCharge(error)) {
            throw new ApiError("DUPLICATE_RENT", 409, (error as Error).message);
          }
          throw error;
        });
      return NextResponse.json(await chargeDtoById(payment.id), { status: 201 });
    }, apiErrorResponse);
  },
);
