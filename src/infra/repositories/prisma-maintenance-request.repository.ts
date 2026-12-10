import type { Prisma, PrismaClient } from "@prisma/client";
import type {
  MaintenanceRequest,
  MaintenanceRequestKind,
  MaintenanceRequestOrigin,
  MaintenanceRequestStatus,
  MaintenanceRequestView,
} from "@/core/maintenance-requests/maintenance-request.entity";
import type {
  CreateMaintenanceRequestData,
  MaintenanceRequestFilter,
  MaintenanceRequestRepository,
  UpdateMaintenanceRequestData,
} from "@/core/maintenance-requests/maintenance-request.repository";

type Row = Prisma.MaintenanceRequestGetPayload<Record<string, never>>;

const VIEW_INCLUDE = {
  vehicle: { select: { id: true, plate: true, model: { select: { name: true, brand: { select: { name: true } } } } } },
  rental: { select: { id: true, code: true } },
  customer: { select: { id: true, name: true } },
  maintenance: {
    select: {
      id: true,
      performedAt: true,
      cost: true,
      performedByCustomerId: true,
      reimbursementRequests: {
        select: { id: true, status: true, amount: true },
        orderBy: { createdAt: "desc" as const },
        take: 1,
      },
    },
  },
  customerDebt: { select: { id: true, amount: true } },
} as const;

type ViewRow = Prisma.MaintenanceRequestGetPayload<{ include: typeof VIEW_INCLUDE }>;

function toEntity(row: Row): MaintenanceRequest {
  return {
    id: row.id,
    vehicleId: row.vehicleId,
    rentalId: row.rentalId,
    customerId: row.customerId,
    origin: row.origin as MaintenanceRequestOrigin,
    kind: (row.kind as MaintenanceRequestKind | null) ?? null,
    description: row.description,
    services: row.services,
    mileage: row.mileage,
    status: row.status as MaintenanceRequestStatus,
    requestedByUserId: row.requestedByUserId,
    requestedByCustomerId: row.requestedByCustomerId,
    maintenanceId: row.maintenanceId,
    customerDebtId: row.customerDebtId,
    resolutionNote: row.resolutionNote,
    resolvedByUserId: row.resolvedByUserId,
    resolvedAt: row.resolvedAt,
    createdAt: row.createdAt,
  };
}

const STATUS_ORDER: Record<string, number> = { OPEN: 0, DONE: 1, DISMISSED: 2 };

export class PrismaMaintenanceRequestRepository implements MaintenanceRequestRepository {
  constructor(private readonly db: PrismaClient) {}

  async claimSubmitted(id: string): Promise<boolean> {
    const { count } = await this.db.maintenanceRequest.updateMany({
      where: { id, submittedAt: null },
      data: { submittedAt: new Date() },
    });
    return count === 1;
  }

  async unsubmittedBefore(cutoff: Date): Promise<string[]> {
    const rows = await this.db.maintenanceRequest.findMany({
      where: { submittedAt: null, createdAt: { lt: cutoff } },
      select: { id: true },
      take: 50,
    });
    return rows.map((r) => r.id);
  }

  async create(data: CreateMaintenanceRequestData): Promise<MaintenanceRequest> {
    return toEntity(await this.db.maintenanceRequest.create({ data }));
  }

  async update(id: string, data: UpdateMaintenanceRequestData): Promise<MaintenanceRequest> {
    return toEntity(await this.db.maintenanceRequest.update({ where: { id }, data }));
  }

  async findById(id: string): Promise<MaintenanceRequest | null> {
    const row = await this.db.maintenanceRequest.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async findViewById(id: string): Promise<MaintenanceRequestView | null> {
    const row = await this.db.maintenanceRequest.findUnique({ where: { id }, include: VIEW_INCLUDE });
    if (!row) return null;
    return (await this.toViews([row]))[0];
  }

  async list(filter: MaintenanceRequestFilter): Promise<MaintenanceRequestView[]> {
    const rows = await this.db.maintenanceRequest.findMany({
      where: {
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.kind ? { kind: filter.kind } : {}),
        ...(filter.vehicleId ? { vehicleId: filter.vehicleId } : {}),
        ...(filter.rentalId ? { rentalId: filter.rentalId } : {}),
        ...(filter.customerId ? { customerId: filter.customerId } : {}),
      },
      include: VIEW_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    const views = await this.toViews(rows);
    return views.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
  }

  async delete(id: string): Promise<void> {
    await this.db.maintenanceRequest.delete({ where: { id } });
  }

  async activeRentalOf(vehicleId: string): Promise<{ id: string; customerId: string } | null> {
    return this.db.rental.findFirst({
      where: { vehicleId, status: "ACTIVE" },
      select: { id: true, customerId: true },
      orderBy: { startDate: "desc" },
    });
  }

  async maintenanceVehicle(maintenanceId: string): Promise<string | null> {
    const m = await this.db.maintenance.findUnique({ where: { id: maintenanceId }, select: { vehicleId: true } });
    return m?.vehicleId ?? null;
  }

  async debtCustomer(customerDebtId: string): Promise<string | null> {
    const d = await this.db.customerDebt.findUnique({ where: { id: customerDebtId }, select: { customerId: true } });
    return d?.customerId ?? null;
  }

  /** Names of who asked / who resolved (staff or customer), in one query each. */
  private async toViews(rows: ViewRow[]): Promise<MaintenanceRequestView[]> {
    const userIds = [...new Set(rows.flatMap((r) => [r.requestedByUserId, r.resolvedByUserId]).filter(Boolean))] as string[];
    const customerIds = [...new Set(rows.map((r) => r.requestedByCustomerId).filter(Boolean))] as string[];
    const [users, customers] = await Promise.all([
      userIds.length ? this.db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [],
      customerIds.length
        ? this.db.customer.findMany({ where: { id: { in: customerIds } }, select: { id: true, name: true } })
        : [],
    ]);
    const userName = new Map(users.map((u) => [u.id, u.name]));
    const customerName = new Map(customers.map((c) => [c.id, c.name]));
    return rows.map((row) => ({
      ...toEntity(row),
      vehicle: {
        id: row.vehicle.id,
        plate: row.vehicle.plate,
        label: `${row.vehicle.model.brand.name} ${row.vehicle.model.name}`,
      },
      rental: row.rental,
      customer: row.customer,
      requestedByName: row.requestedByCustomerId
        ? (customerName.get(row.requestedByCustomerId) ?? null)
        : row.requestedByUserId
          ? (userName.get(row.requestedByUserId) ?? null)
          : null,
      resolvedByName: row.resolvedByUserId ? (userName.get(row.resolvedByUserId) ?? null) : null,
      maintenance: row.maintenance
        ? {
            id: row.maintenance.id,
            performedAt: row.maintenance.performedAt,
            cost: row.maintenance.cost?.toNumber() ?? null,
            // Paid by the customer: registered by him, or refunded to him.
            paidByCustomer:
              row.maintenance.performedByCustomerId !== null || row.maintenance.reimbursementRequests.length > 0,
            reimbursement: row.maintenance.reimbursementRequests[0]
              ? {
                  id: row.maintenance.reimbursementRequests[0].id,
                  status: row.maintenance.reimbursementRequests[0].status,
                  amount: row.maintenance.reimbursementRequests[0].amount.toNumber(),
                }
              : null,
          }
        : null,
      customerDebt: row.customerDebt ? { id: row.customerDebt.id, amount: row.customerDebt.amount.toNumber() } : null,
    }));
  }
}
