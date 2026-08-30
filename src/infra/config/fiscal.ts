import { env } from "./env";

/**
 * Fiscal defaults for NFS-e issuance. Service description/ISS are fixed; the
 * municipal service varies per environment (sandbox uses the LC116 item, prod
 * uses the unified national code 150307), so it comes from env vars — defaults =
 * sandbox São Gonçalo 15.03. Set ASAAS_MUNICIPAL_SERVICE_* on Railway for prod
 * (150307 "Locação de bens e equipamentos em geral", validado com o contador).
 */
export const FISCAL = {
  serviceDescription:
    "Locação de veículos automotores e motocicletas sem condutor para fins de transporte e mobilidade urbana.",
  observations: "",
  /** ISS rate (%). Locação de bem móvel é isenta (STF SV 31) → 0. */
  issRate: 0,
  /** Código NBS (Nomenclatura Brasileira de Serviços) — nacional, fixo. */
  nbsCode: "1.1101.12.00",
  municipalServiceCode: env.ASAAS_MUNICIPAL_SERVICE_CODE,
  municipalServiceName: env.ASAAS_MUNICIPAL_SERVICE_NAME,
} as const;

export type FiscalDefaults = typeof FISCAL;
