import { NotFoundError, ValidationError } from "../shared/errors";
import type { EventBus } from "../ports/event-bus.port";
import { MAINTENANCE_SERVICES } from "../maintenances/maintenance.entity";
import { MAINTENANCE_REQUEST_KINDS } from "./maintenance-request.entity";
import type {
  MaintenanceRequest,
  MaintenanceRequestKind,
  MaintenanceRequestOrigin,
  MaintenanceRequestView,
} from "./maintenance-request.entity";
import type {
  MaintenanceRequestFilter,
  MaintenanceRequestRepository,
} from "./maintenance-request.repository";

export interface CreateMaintenanceRequestInput {
  vehicleId: string;
  /** The customer's own rental (portal); absent = the vehicle's running one. */
  rentalId?: string | null;
  origin: MaintenanceRequestOrigin;
  /** Preventive or corrective (required in the portal; the team may leave it out). */
  kind?: MaintenanceRequestKind | null;
  description: string;
  services?: string[];
  mileage?: number | null;
  requestedByUserId?: string | null;
  requestedByCustomerId?: string | null;
}

export const MAX_MILEAGE = 9_999_999;

/**
 * Maintenance requests ("pedidos de manutenção"). Only records: no deadline,
 * no automatic charge. The photo of the dashboard is filed by the caller
 * (documents are polymorphic), which undoes the request if it can't be stored.
 */
export class MaintenanceRequestService {
  constructor(
    private readonly repo: MaintenanceRequestRepository,
    private readonly events: EventBus,
  ) {}

  async create(input: CreateMaintenanceRequestInput): Promise<MaintenanceRequest> {
    const fields: Record<string, string> = {};
    const description = input.description?.trim() ?? "";
    if (!description) fields.description = "Diga o que precisa ser feito";
    if (description.length > 2000) fields.description = "Descrição longa demais";
    const mileage = input.mileage ?? null;
    if (mileage !== null && (!Number.isInteger(mileage) || mileage <= 0 || mileage > MAX_MILEAGE)) {
      fields.mileage = "Confira o km do painel";
    }
    const services = [...new Set(input.services ?? [])];
    if (services.some((s) => !(MAINTENANCE_SERVICES as readonly string[]).includes(s))) {
      fields.services = "Serviço inválido";
    }
    const kind = input.kind ?? null;
    if (kind && !(MAINTENANCE_REQUEST_KINDS as readonly string[]).includes(kind)) {
      fields.kind = "Escolha preventiva ou corretiva";
    }
    if (Object.keys(fields).length) throw new ValidationError("Dados inválidos", fields);

    let rentalId = input.rentalId ?? null;
    let customerId: string | null = null;
    if (!rentalId) {
      const running = await this.repo.activeRentalOf(input.vehicleId);
      rentalId = running?.id ?? null;
      customerId = running?.customerId ?? null;
    }
    if (input.requestedByCustomerId) customerId = input.requestedByCustomerId;

    const created = await this.repo.create({
      vehicleId: input.vehicleId,
      rentalId,
      customerId,
      origin: input.origin,
      kind,
      description,
      services,
      mileage,
      requestedByUserId: input.requestedByUserId ?? null,
      requestedByCustomerId: input.requestedByCustomerId ?? null,
    });
    this.events.publish({
      type: "maintenance_request.created",
      payload: {
        id: created.id,
        vehicleId: created.vehicleId,
        rentalId: created.rentalId,
        customerId: created.customerId,
        origin: created.origin,
      },
    });
    return created;
  }

  /**
   * "Envio concluído": the request and its photos are stored. Publishes
   * `maintenance_request.submitted` once (the team's notice).
   */
  async submit(id: string): Promise<boolean> {
    const r = await this.repo.findById(id);
    if (!r) return false;
    if (!(await this.repo.claimSubmitted(id))) return false;
    this.events.publish({
      type: "maintenance_request.submitted",
      payload: { id: r.id, vehicleId: r.vehicleId, rentalId: r.rentalId, customerId: r.customerId },
    });
    return true;
  }

  /** The job: requests left unmarked after `cutoff` (a crash between the photo and the notice). */
  async submitStale(cutoff: Date): Promise<number> {
    let n = 0;
    for (const id of await this.repo.unsubmittedBefore(cutoff)) {
      if (await this.submit(id).catch(() => false)) n++;
    }
    return n;
  }

  async getById(id: string): Promise<MaintenanceRequest> {
    const r = await this.repo.findById(id);
    if (!r) throw new NotFoundError("MaintenanceRequest", id);
    return r;
  }

  async view(id: string): Promise<MaintenanceRequestView> {
    const r = await this.repo.findViewById(id);
    if (!r) throw new NotFoundError("MaintenanceRequest", id);
    return r;
  }

  list(filter: MaintenanceRequestFilter = {}): Promise<MaintenanceRequestView[]> {
    return this.repo.list(filter);
  }

  /** "Virou manutenção": a maintenance of the SAME vehicle. Closes the request. */
  async linkMaintenance(id: string, maintenanceId: string, byUserId: string | null): Promise<MaintenanceRequest> {
    const r = await this.getById(id);
    if (r.status === "DISMISSED") throw new ValidationError("O pedido foi dispensado: reabra antes de ligar uma manutenção");
    if (r.maintenanceId && r.maintenanceId !== maintenanceId) {
      throw new ValidationError("Este pedido já virou outra manutenção");
    }
    const vehicleId = await this.repo.maintenanceVehicle(maintenanceId);
    if (!vehicleId) throw new NotFoundError("Maintenance", maintenanceId);
    if (vehicleId !== r.vehicleId) throw new ValidationError("A manutenção é de outro veículo");
    return this.close(r, { maintenanceId }, byUserId);
  }

  /** "Cobrar do cliente": a debt of the request's customer (when it has one). */
  async linkDebt(id: string, customerDebtId: string, byUserId: string | null): Promise<MaintenanceRequest> {
    const r = await this.getById(id);
    if (r.status === "DISMISSED") throw new ValidationError("O pedido foi dispensado: reabra antes de cobrar do cliente");
    if (r.customerDebtId && r.customerDebtId !== customerDebtId) {
      throw new ValidationError("Este pedido já foi cobrado do cliente");
    }
    const customerId = await this.repo.debtCustomer(customerDebtId);
    if (!customerId) throw new NotFoundError("CustomerDebt", customerDebtId);
    if (r.customerId && customerId !== r.customerId) {
      throw new ValidationError("O débito é de outro cliente");
    }
    return this.close(r, { customerDebtId }, byUserId);
  }

  async dismiss(id: string, note: string, byUserId: string | null): Promise<MaintenanceRequest> {
    const r = await this.getById(id);
    if (r.status !== "OPEN") throw new ValidationError("Só um pedido em aberto pode ser dispensado");
    const reason = note?.trim() ?? "";
    if (!reason) throw new ValidationError("Diga o motivo", { resolutionNote: "Diga o motivo" });
    const updated = await this.repo.update(id, {
      status: "DISMISSED",
      resolutionNote: reason.slice(0, 500),
      resolvedByUserId: byUserId,
      resolvedAt: new Date(),
    });
    this.publishUpdated(updated);
    return updated;
  }

  /** Back to open: a dismissed request, or one whose links were all undone. */
  async reopen(id: string): Promise<MaintenanceRequest> {
    const r = await this.getById(id);
    if (r.status === "OPEN") return r;
    if (r.status === "DONE" && (r.maintenanceId || r.customerDebtId)) {
      throw new ValidationError("O pedido já virou manutenção ou débito");
    }
    const updated = await this.repo.update(id, {
      status: "OPEN",
      resolutionNote: null,
      resolvedByUserId: null,
      resolvedAt: null,
    });
    this.publishUpdated(updated);
    return updated;
  }

  /** Only the one who registered by mistake: a request still open. */
  async delete(id: string): Promise<void> {
    const r = await this.getById(id);
    if (r.status !== "OPEN") throw new ValidationError("Só um pedido em aberto pode ser excluído");
    await this.repo.delete(id);
    this.publishUpdated(r);
  }

  private async close(
    r: MaintenanceRequest,
    link: { maintenanceId?: string; customerDebtId?: string },
    byUserId: string | null,
  ): Promise<MaintenanceRequest> {
    const updated = await this.repo.update(r.id, {
      ...link,
      status: "DONE",
      resolutionNote: null,
      resolvedByUserId: r.resolvedByUserId ?? byUserId,
      resolvedAt: r.resolvedAt ?? new Date(),
    });
    this.publishUpdated(updated);
    return updated;
  }

  private publishUpdated(r: MaintenanceRequest): void {
    this.events.publish({
      type: "maintenance_request.updated",
      payload: { id: r.id, vehicleId: r.vehicleId, rentalId: r.rentalId, customerId: r.customerId, status: r.status },
    });
  }
}
