import { NextResponse } from "next/server";
import { isRentLike } from "@/core/payments/payment.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { buildChargeDescription } from "@/lib/charge-description";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toInvoiceDto } from "@/app/api/v1/invoices/invoice-dto";
import { money, optIsoDate, readJson } from "@/app/api/v1/charges/charge-write";

export const OPTIONS = preflight;

const monthFmt = new Intl.DateTimeFormat("pt-BR", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * GET /api/v1/rentals/:id/invoices → {items: [NF], suggestions{rentMonths[{key
 * (YYYY-MM), label, sum, serviceDescription}], caution{sum,
 * serviceDescription}}, error}. NFs of THIS rental (read-through, externalReference
 * = rental) + what the gestão's dialog pre-fills: Aluguel = the month's rent
 * charges summed ("Competência <mês>"), Caução = the caução charges summed.
 * Asaas down → `items: []` + `error` (the suggestions still come).
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const rental = await container.rentals.getById(id); // 404
    const charges = await container.billing.listChargesByRental(id);

    const describe = (purpose: "RENT" | "CAUTION", label: string | null) =>
      buildChargeDescription({
        purpose,
        ratePeriod: rental.ratePeriod,
        vehicle: rental.vehicle,
        code: rental.code,
        installmentLabel: label,
      });
    const byMonth = new Map<string, number>();
    for (const c of charges) {
      if (isRentLike(c.purpose) && c.dueDate) {
        const key = new Date(c.dueDate).toISOString().slice(0, 7);
        byMonth.set(key, (byMonth.get(key) ?? 0) + c.amount);
      }
    }
    const rentMonths = [...byMonth.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, sum]) => {
        const label = monthFmt.format(new Date(`${key}-01T00:00:00Z`));
        return {
          key,
          label,
          sum: Math.round(sum * 100) / 100,
          serviceDescription: describe("RENT", `Competência ${label}`),
        };
      });
    const cautionSum = charges
      .filter((c) => c.purpose === "CAUTION")
      .reduce((s, c) => s + c.amount, 0);

    let items: ReturnType<typeof toInvoiceDto>[] = [];
    let error: string | null = null;
    try {
      items = (await container.billing.listInvoicesForCustomer(rental.customer.id))
        .filter((inv) => inv.externalReference === id)
        .map(toInvoiceDto);
    } catch (e) {
      error = (e as Error).message || "Asaas indisponível";
    }

    return NextResponse.json({
      items,
      suggestions: {
        rentMonths,
        caution: {
          sum: Math.round(cautionSum * 100) / 100,
          serviceDescription: describe("CAUTION", null),
        },
      },
      error,
    });
  },
);

/**
 * POST /api/v1/rentals/:id/invoices {value, serviceDescription, effectiveDate?
 * (padrão hoje)} → 201 NF. IK. Issued for the rental's customer, tied to the
 * rental (externalReference). Take value/description from GET's
 * `suggestions` (the gestão's are read-only; value editable). Asaas refusing
 * (fiscal config, customer profile incomplete…) → 502 with its message.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    return idempotent(req, staff.id, async () => {
      const body = await readJson(req);
      const rental = await container.rentals.getById(id); // 404
      const value = money(body.value, "value");
      const serviceDescription = String(body.serviceDescription ?? "").trim();
      if (!serviceDescription) {
        const m = "Informe a descrição do serviço";
        throw new ValidationError(m, { serviceDescription: m });
      }
      const effectiveDate =
        optIsoDate(body.effectiveDate, "effectiveDate") ?? new Date().toISOString().slice(0, 10);
      const inv = await container.billing.issueInvoice({
        customerId: rental.customer.id,
        rentalId: id,
        serviceDescription,
        value,
        effectiveDate,
      });
      return NextResponse.json(
        {
          id: inv.externalId,
          status: inv.status,
          number: null,
          value,
          serviceDescription,
          effectiveDate,
          pdfUrl: inv.pdfUrl,
          rentalId: id,
        },
        { status: 201 },
      );
    }, apiErrorResponse);
  },
);
