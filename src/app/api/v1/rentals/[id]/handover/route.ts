import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toRentalDetailDto } from "../../rental-dto";
import { rentalSignatureFields } from "../../rental-signature";

export const OPTIONS = preflight;

/**
 * POST /api/v1/rentals/:id/handover {date (YYYY-MM-DD), inspectionId?} → the
 * rental. "Registrar retirada": the vehicle left with the customer on `date`
 * and the rent counts from it. A rental not active yet becomes ACTIVE; an
 * active one has the date corrected. The exit inspection is optional: the one
 * sent, else the company's (LESSOR) latest inspection of this rental done from
 * the day before the handover on is linked; none = recorded as "without
 * inspection" (for the record only — never shown). Future date → 422; draft or
 * finished rental → 409. Before the contract is signed (or dated before the
 * signature) it is allowed, and the rental carries `handoverWarning`.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const date = String(body.date ?? "").trim();
    await container.rentals.getById(id); // 404

    let inspectionId: string | null = null;
    const sent = typeof body.inspectionId === "string" ? body.inspectionId.trim() : "";
    if (sent) {
      const found = await prisma.inspection.findFirst({
        where: { id: sent, rentalId: id },
        select: { id: true },
      });
      if (!found) {
        const m = "Esta vistoria não é desta locação";
        throw new ValidationError(m, { inspectionId: m });
      }
      inspectionId = found.id;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const dayBefore = new Date(`${date}T00:00:00.000Z`);
      dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);
      const latest = await prisma.inspection.findFirst({
        where: { rentalId: id, performedBy: "LESSOR", createdAt: { gte: dayBefore } },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      inspectionId = latest?.id ?? null;
    }

    const rental = await container.rentals.registerHandover(id, {
      date,
      byUserId: staff.id,
      inspectionId,
      today: todayCalendarInBrasilia(),
    });
    return NextResponse.json({ ...toRentalDetailDto(rental), ...(await rentalSignatureFields(rental)) });
  },
);
