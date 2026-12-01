export const MAINTENANCE_REQUEST_ORIGINS = ["CUSTOMER", "STAFF", "ASSISTANT"] as const;
export type MaintenanceRequestOrigin = (typeof MAINTENANCE_REQUEST_ORIGINS)[number];

export const MAINTENANCE_REQUEST_STATUSES = ["OPEN", "DONE", "DISMISSED"] as const;
export type MaintenanceRequestStatus = (typeof MAINTENANCE_REQUEST_STATUSES)[number];

/**
 * Someone saw the vehicle needs a service ("preciso trocar o óleo", "o cliente
 * viu que precisa trocar a relação"). Not a performed maintenance yet: it is
 * closed when it becomes one (new or existing), a customer debt, or is
 * dismissed. The dashboard km and its photo are required.
 */
export interface MaintenanceRequest {
  id: string;
  vehicleId: string;
  /** The vehicle's running rental when it was asked (= the customer), if any. */
  rentalId: string | null;
  customerId: string | null;
  origin: MaintenanceRequestOrigin;
  description: string;
  services: string[];
  mileage: number;
  status: MaintenanceRequestStatus;
  requestedByUserId: string | null;
  requestedByCustomerId: string | null;
  maintenanceId: string | null;
  customerDebtId: string | null;
  resolutionNote: string | null;
  resolvedByUserId: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
}

/** Read model for lists: the request with the names a screen shows. */
export interface MaintenanceRequestView extends MaintenanceRequest {
  vehicle: { id: string; plate: string; label: string };
  rental: { id: string; code: string } | null;
  customer: { id: string; name: string } | null;
  /** Who asked: the customer, or the staff member (screen or assistant). */
  requestedByName: string | null;
  resolvedByName: string | null;
  maintenance: {
    id: string;
    performedAt: Date;
    cost: number | null;
    /** The customer paid it (registered in the portal): he charges us, not the reverse. */
    paidByCustomer: boolean;
    /** His refund for it (the latest one), if he asked. */
    reimbursement: { id: string; status: string; amount: number } | null;
  } | null;
  customerDebt: { id: string; amount: number } | null;
}
