/**
 * Fiscal defaults for NFS-e issuance. These mirror the "serviço padrão"
 * configured in Asaas, so the emit modal comes pre-filled and staff only tweak
 * per note when needed. Constant for now; can move to env/settings later.
 *
 * `municipalServiceCode` is left blank on purpose: with a default service
 * configured in Asaas, the municipal service is resolved there. If the provider
 * rejects an issue for a missing municipal service, fill it in here.
 */
export const FISCAL = {
  serviceDescription:
    "Locação de veículos automotores e motocicletas sem condutor para fins de transporte e mobilidade urbana.",
  observations: "",
  municipalServiceCode: "",
  /** ISS rate (%) — the default service uses 0. */
  issRate: 0,
} as const;

export type FiscalDefaults = typeof FISCAL;
