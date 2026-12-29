import type {
  MaintenanceRequest,
  MaintenanceRequestKind,
  MaintenanceRequestOrigin,
  MaintenanceRequestStatus,
  MaintenanceRequestView,
} from "./maintenance-request.entity";

export interface CreateMaintenanceRequestData {
  vehicleId: string;
  rentalId: string | null;
  customerId: string | null;
  origin: MaintenanceRequestOrigin;
  kind: MaintenanceRequestKind | null;
  description: string;
  services: string[];
  mileage: number | null;
  requestedByUserId: string | null;
  requestedByCustomerId: string | null;
}

export type UpdateMaintenanceRequestData = Partial<
  Pick<
    MaintenanceRequest,
    | "status"
    | "maintenanceId"
    | "customerDebtId"
    | "resolutionNote"
    | "resolvedByUserId"
    | "resolvedAt"
  >
>;

export interface MaintenanceRequestFilter {
  status?: MaintenanceRequestStatus;
  kind?: MaintenanceRequestKind;
  vehicleId?: string;
  rentalId?: string;
  customerId?: string;
}

export interface MaintenanceRequestRepository {
  create(data: CreateMaintenanceRequestData): Promise<MaintenanceRequest>;
  update(id: string, data: UpdateMaintenanceRequestData): Promise<MaintenanceRequest>;
  findById(id: string): Promise<MaintenanceRequest | null>;
  findViewById(id: string): Promise<MaintenanceRequestView | null>;
  /** Open first, then newest first. */
  list(filter: MaintenanceRequestFilter): Promise<MaintenanceRequestView[]>;
  delete(id: string): Promise<void>;
  /** "Envio concluído": marks it once (true = this call did). */
  claimSubmitted(id: string): Promise<boolean>;
  /** Created before `cutoff` and never marked as sent (the client didn't say). */
  unsubmittedBefore(cutoff: Date): Promise<string[]>;
  /** The vehicle's rental running now (ACTIVE), to tie the request to the customer. */
  activeRentalOf(vehicleId: string): Promise<{ id: string; customerId: string } | null>;
  /** Vehicle of a maintenance / customer of a debt, to check a link makes sense. */
  maintenanceVehicle(maintenanceId: string): Promise<string | null>;
  debtCustomer(customerDebtId: string): Promise<string | null>;
}
