import { z } from "zod";
import { MAINTENANCE_SERVICES, MAINTENANCE_TYPES } from "@/core/maintenances/maintenance.entity";
import type { ReimbursementRequest } from "@/core/reimbursements/reimbursement.entity";
import { assertApprovable, checkPaid, type PaidCommand } from "@/core/reimbursements/reimbursement.service";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { NotFoundError, ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { linkRequestToMaintenance } from "@/lib/maintenance-requests/link";
import { hasOdometerPhoto, requireOdometerFrom } from "@/lib/maintenances/odometer";

/** Days around the request date where a maintenance may be the one it paid for. */
export const CANDIDATE_WINDOW_DAYS = 45;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The new maintenance born from a request (the vehicle comes from its rental). */
export const newMaintenanceSchema = z.object({
  vehicleId: z.string().trim().min(1).max(60).optional(),
  type: z.enum(MAINTENANCE_TYPES, { errorMap: () => ({ message: "Tipo inválido" }) }),
  performedAt: z.string().regex(ISO_DAY, "Data inválida"),
  services: z.array(z.enum(MAINTENANCE_SERVICES)).min(1, "Informe ao menos um serviço").max(9),
  serviceDetails: z.record(z.string().trim().max(120)).nullable().optional(),
  mileage: z.number().int().min(0).max(2_000_000).nullable().optional(),
  cost: z.number().min(0).max(1_000_000).nullable().optional(),
  provider: z.string().trim().max(160).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
});
export type NewMaintenanceInput = z.infer<typeof newMaintenanceSchema>;

/** How the staff ties the approval: the 3 cases (one is required). */
export const approveLinkSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("EXISTING"), maintenanceId: z.string().trim().min(1).max(60) }),
  z.object({ mode: z.literal("NEW"), maintenance: newMaintenanceSchema }),
  z.object({
    mode: z.literal("NONE"),
    reason: z.string().trim().min(3, "Diga por que não é manutenção").max(500),
  }),
]);
export type ApproveLink = z.infer<typeof approveLinkSchema>;

/** Reads the link from a request body, with the field errors the screen shows. */
export function parseApproveLink(value: unknown): ApproveLink {
  const parsed = approveLinkSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  const field = issue?.path.at(-1);
  const message = issue?.message ?? "Dados inválidos";
  throw new ValidationError(
    message.startsWith("Invalid") || message.startsWith("Required") ? "Escolha a manutenção, crie uma ou diga por que não é manutenção" : message,
    field ? { [String(field)]: message } : undefined,
  );
}

async function mustFind(id: string): Promise<ReimbursementRequest> {
  const request = await container.reimbursements.getById(id);
  if (!request) throw new NotFoundError("Reimbursement", id);
  return request;
}

/** The vehicle the request is about: its rental's. */
export async function requestVehicle(request: Pick<ReimbursementRequest, "rentalId">) {
  if (!request.rentalId) return null;
  const rental = await prisma.rental.findUnique({
    where: { id: request.rentalId },
    select: { vehicle: { select: { id: true, plate: true } } },
  });
  return rental?.vehicle ?? null;
}

/**
 * Copies the request's files (receipts, odometer photo…) into the maintenance,
 * each under the category with the same name. A COPY (own bytes, own key): the
 * customer still sees them on the request, and deleting one never takes the other.
 */
export async function copyRequestFilesToMaintenance(requestId: string, maintenanceId: string): Promise<number> {
  const docs = await container.documents.listByOwner("REIMBURSEMENT", requestId);
  if (!docs.length) return 0;
  const categories = await prisma.documentCategory.findMany({ where: { ownerType: "MAINTENANCE" } });
  let copied = 0;
  for (const doc of docs) {
    const body = await container.documents.readFile(doc.storageKey);
    if (!body) continue;
    const categoryId = categories.find((c) => c.slug === doc.category?.slug)?.id ?? null;
    await container.documents.attach({
      ownerType: "MAINTENANCE",
      ownerId: maintenanceId,
      categoryId,
      filename: doc.filename,
      contentType: doc.contentType,
      body,
    });
    copied += 1;
  }
  return copied;
}

export interface ApproveResult {
  request: ReimbursementRequest;
  /** Set when a maintenance was created from the request. */
  createdMaintenanceId: string | null;
  copiedFiles: number;
}

/**
 * Validates everything BEFORE writing (so a refused approval leaves no orphan
 * maintenance), then: links an existing maintenance, creates one from the
 * request (files copied), or records why it isn't one — and approves.
 */
export async function checkApproval(id: string, link: ApproveLink, maintenanceRequestId?: string | null) {
  const request = await mustFind(id);
  assertApprovable(request);
  const vehicle = await requestVehicle(request);
  if (maintenanceRequestId) await checkMaintenanceRequest(maintenanceRequestId, link, vehicle?.id ?? null);

  if (link.mode === "EXISTING") {
    const m = await prisma.maintenance.findUnique({
      where: { id: link.maintenanceId },
      select: { id: true, vehicleId: true, vehicle: { select: { plate: true } } },
    });
    if (!m) throw new ValidationError("Manutenção não encontrada");
    if (vehicle && m.vehicleId !== vehicle.id) {
      throw new ValidationError(`Essa manutenção é de outro veículo (${m.vehicle.plate}); o pedido é da ${vehicle.plate}.`);
    }
    const other = await prisma.reimbursementRequest.findFirst({
      where: { maintenanceId: m.id, status: { not: "REJECTED" }, NOT: { id: request.id } },
      select: { id: true },
    });
    if (other) throw new ValidationError("Essa manutenção já está ligada a outro pedido de reembolso");
    return { request, vehicle, vehicleId: m.vehicleId };
  }
  if (link.mode === "NEW") {
    const vehicleId = vehicle?.id ?? link.maintenance.vehicleId ?? null;
    if (!vehicleId) {
      throw new ValidationError("O pedido não tem locação: escolha o veículo da manutenção", { vehicleId: "Escolha o veículo" });
    }
    if (!vehicle) {
      const exists = await prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { id: true } });
      if (!exists) throw new ValidationError("Veículo não encontrado", { vehicleId: "Veículo não encontrado" });
    }
    if (new Date(`${link.maintenance.performedAt}T00:00:00Z`) > todayCalendarInBrasilia()) {
      throw new ValidationError("A data da manutenção está no futuro", { performedAt: "Data no futuro" });
    }
    // Every new maintenance has km + dashboard photo (01/12/2026): the refund
    // request's (required since 30/11) or the maintenance request's count.
    if (!(link.maintenance.mileage ?? request.mileage)) {
      throw new ValidationError("Informe o km do painel da manutenção", { mileage: "Informe o km do painel" });
    }
    const photo =
      (await hasOdometerPhoto("REIMBURSEMENT", request.id)) ||
      (maintenanceRequestId ? await hasOdometerPhoto("MAINTENANCE_REQUEST", maintenanceRequestId) : false);
    requireOdometerFrom(photo, "anexe a foto do painel ao pedido de reembolso (botão Anexar) antes de criar a manutenção");
    return { request, vehicle, vehicleId };
  }
  return { request, vehicle, vehicleId: vehicle?.id ?? null };
}

/**
 * The customer paid what a maintenance request asked for: the request closes
 * with the approved maintenance. Only an OPEN request of the same vehicle, and
 * only when the approval is a maintenance ("Não é manutenção" can't close it).
 */
async function checkMaintenanceRequest(requestId: string, link: ApproveLink, vehicleId: string | null) {
  if (link.mode === "NONE") {
    throw new ValidationError("\"Não é manutenção\" não resolve um pedido de manutenção", {
      maintenanceRequestId: "Tire o pedido ou ligue a uma manutenção",
    });
  }
  const r = await container.maintenanceRequests.getById(requestId);
  if (r.status !== "OPEN") throw new ValidationError("Esse pedido de manutenção não está mais em aberto");
  const target =
    link.mode === "EXISTING"
      ? (await prisma.maintenance.findUnique({ where: { id: link.maintenanceId }, select: { vehicleId: true } }))?.vehicleId
      : (vehicleId ?? link.maintenance.vehicleId);
  if (target && r.vehicleId !== target) throw new ValidationError("O pedido de manutenção é de outro veículo");
}

/** Closes the request with the approved maintenance (best effort: the approval stands). */
async function closeMaintenanceRequest(requestId: string | null | undefined, maintenanceId: string, userId: string) {
  if (!requestId) return;
  await linkRequestToMaintenance(requestId, maintenanceId, userId).catch((error) => {
    console.warn(`[reimbursements] pedido de manutenção ${requestId} não foi ligado:`, (error as Error).message);
  });
}

export async function approveReimbursement(
  id: string,
  userId: string,
  link: ApproveLink,
  maintenanceRequestId?: string | null,
  /** "Já paguei por fora": approved and paid in one write. */
  paid: PaidCommand | null = null,
): Promise<ApproveResult> {
  // The payment data first: a bad value must not leave a maintenance created.
  if (paid) checkPaid(paid);
  const { request, vehicleId } = await checkApproval(id, link, maintenanceRequestId);

  if (link.mode === "EXISTING") {
    const approved = await container.reimbursements.approve(id, userId, { maintenanceId: link.maintenanceId }, paid);
    await closeMaintenanceRequest(maintenanceRequestId, link.maintenanceId, userId);
    return { request: approved, createdMaintenanceId: null, copiedFiles: 0 };
  }
  if (link.mode === "NONE") {
    const approved = await container.reimbursements.approve(id, userId, { notMaintenanceReason: link.reason }, paid);
    return { request: approved, createdMaintenanceId: null, copiedFiles: 0 };
  }

  const m = link.maintenance;
  const description = [m.description?.trim() || request.reason, "Paga pelo cliente (reembolso)."]
    .filter(Boolean)
    .join("\n");
  const created = await container.maintenances.create({
    vehicleId: vehicleId!,
    rentalId: request.rentalId,
    type: m.type,
    performedAt: new Date(`${m.performedAt}T00:00:00Z`),
    services: m.services,
    serviceDetails: m.serviceDetails && Object.keys(m.serviceDetails).length ? m.serviceDetails : null,
    mileage: (m.mileage ?? request.mileage)!,
    cost: m.cost ?? request.amount,
    provider: m.provider ?? undefined,
    description,
    performedByUserId: userId,
    // The customer paid the shop; this reimbursement pays him back.
    paidBy: "CUSTOMER_REIMBURSABLE",
  });
  const approved = await container.reimbursements.approve(id, userId, { maintenanceId: created.id }, paid);
  await closeMaintenanceRequest(maintenanceRequestId, created.id, userId);
  // Files last: a copy that fails doesn't undo an approval already recorded.
  const copiedFiles = await copyRequestFilesToMaintenance(id, created.id).catch((error) => {
    console.warn(`[reimbursements] cópia dos anexos para a manutenção falhou (${id}):`, (error as Error).message);
    return 0;
  });
  return { request: approved, createdMaintenanceId: created.id, copiedFiles };
}

/**
 * Maintenances of the request's vehicle around its date, without another live
 * request: the ones it may have paid for, most likely first ("exact" = same
 * value; "close" = within a week).
 */
export async function maintenanceCandidates(request: ReimbursementRequest) {
  const vehicle = await requestVehicle(request);
  if (!vehicle) return { vehicle: null, candidates: [] };
  const around = request.createdAt.getTime();
  const rows = await prisma.maintenance.findMany({
    where: {
      vehicleId: vehicle.id,
      performedAt: {
        gte: new Date(around - CANDIDATE_WINDOW_DAYS * 86_400_000),
        lte: new Date(around + CANDIDATE_WINDOW_DAYS * 86_400_000),
      },
    },
    include: {
      rental: { select: { code: true } },
      reimbursementRequests: { where: { status: { not: "REJECTED" } }, select: { id: true } },
    },
    orderBy: { performedAt: "desc" },
  });
  const candidates = rows
    .filter((m) => m.reimbursementRequests.every((r) => r.id === request.id))
    .map((m) => {
      const cost = m.cost != null ? m.cost.toNumber() : null;
      const days = Math.abs(m.performedAt.getTime() - around) / 86_400_000;
      const match: "exact" | "close" | null =
        cost != null && Math.abs(cost - request.amount) < 0.005 ? "exact" : days <= 7 ? "close" : null;
      return {
        id: m.id,
        performedAt: m.performedAt,
        type: m.type,
        services: m.services,
        cost,
        provider: m.provider,
        description: m.description,
        mileage: m.mileage,
        rentalCode: m.rental?.code ?? null,
        match,
        days,
      };
    })
    .sort((a, b) => rank(a.match) - rank(b.match) || a.days - b.days);
  for (const c of candidates) delete (c as { days?: number }).days;
  return { vehicle, candidates };
}

const rank = (m: "exact" | "close" | null) => (m === "exact" ? 0 : m === "close" ? 1 : 2);
