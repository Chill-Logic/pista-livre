/**
 * LOCADORA (lessor) data used to fill company.* variables in contracts.
 * Constant for now; can move to env/settings later without touching the domain.
 */
export const COMPANY = {
  legalName: "PISTA LIVRE LOCACOES LTDA",
  cnpj: "66.792.258/0001-86",
  address:
    "Rua Projetada, 177 - 0103 - BLOCO 02 - FONSECA NITERÓI - RJ",
  zip: "24.130-773",
  representative: "Leonardo da Silva Neves",
  /** City used for the signature place/date line and the forum. */
  city: "Rio de Janeiro",
} as const;

export type CompanyInfo = typeof COMPANY;
