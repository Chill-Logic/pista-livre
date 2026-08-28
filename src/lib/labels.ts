/**
 * Presentation-layer translations for domain enum values. The domain keeps its
 * English codes (VehicleStatus, PaymentStatus…); this maps them to the
 * Portuguese labels shown in the UI. Keys are the raw enum values.
 */
export const VEHICLE_STATUS_LABELS: Record<string, string> = {
  AVAILABLE: "Disponível",
  RENTED: "Alugado",
  MAINTENANCE: "Manutenção",
  INACTIVE: "Inativo",
};

export function vehicleStatusLabel(status: string): string {
  return VEHICLE_STATUS_LABELS[status] ?? status;
}

export const RATE_PERIOD_LABELS: Record<string, string> = {
  DAILY: "Diária",
  WEEKLY: "Semanal",
  MONTHLY: "Mensal",
  YEARLY: "Anual",
};

// Short suffix for prices, e.g. "R$ 180,00 /dia".
export const RATE_PERIOD_SUFFIX: Record<string, string> = {
  DAILY: "dia",
  WEEKLY: "semana",
  MONTHLY: "mês",
  YEARLY: "ano",
};

export function ratePeriodLabel(period: string): string {
  return RATE_PERIOD_LABELS[period] ?? period;
}

export function ratePeriodSuffix(period: string): string {
  return RATE_PERIOD_SUFFIX[period] ?? period;
}

export const USER_ROLE_LABELS: Record<string, string> = {
  ADMIN: "Administrador",
  AGENT: "Agente",
};

export function userRoleLabel(role: string): string {
  return USER_ROLE_LABELS[role] ?? role;
}
