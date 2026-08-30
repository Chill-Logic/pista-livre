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
  /** ISS rate (%). Locação de bem móvel é isenta (STF SV 31) → 0. */
  issRate: 0,
  // Serviço municipal exigido pelo Asaas (não herda do serviço padrão via API).
  // Preencher com o item correto da cidade — GET /v3/invoices/municipalServices.
  // `id` é o externalId do Asaas; `code` é o subitem LC116 (ex.: "15.03"); `name`
  // é a descrição do item.
  // São Gonçalo/RJ — item LC116 15.03 ("...bens e equipamentos em geral"), o mais
  // próximo de "locação de bens". ⚠️ CONFIRMAR com o contador se é o item fiscal
  // correto p/ locação de veículos. (Descoberto via GET /invoices/municipalServices.)
  municipalServiceId: "199579",
  municipalServiceCode: "15.03",
  municipalServiceName:
    "Locação e manutenção de cofres particulares, de terminais eletrônicos, de terminais de atendimento e de bens e equipamentos em geral.",
} as const;

export type FiscalDefaults = typeof FISCAL;
