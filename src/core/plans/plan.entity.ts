import type { RatePeriod } from "../vehicles/vehicle.entity";

/**
 * Plano comercial ofertado ao cliente — o "cardápio" do vendedor. É a OFERTA
 * (valor, prazo, o que está incluso), não o contrato: ao efetivar, a Rental
 * congela o valor acordado. Existe para que o questionário público e a proposta
 * mostrem preço real, editável pelo sócio sem deploy.
 */
export interface Plan {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  rate: number;
  ratePeriod: RatePeriod;
  /** Duração do contrato em meses; null = sem prazo fixo (flexível). */
  durationMonths: number | null;
  renewable: boolean;
  noFidelity: boolean;
  /** Ao cumprir o contrato, o veículo passa a ser do cliente. */
  ownershipAtEnd: boolean;
  highlights: string[];
  active: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Itens inclusos que a operação oferece hoje — sugestões no form de plano. */
export const SUGGESTED_PLAN_HIGHLIGHTS = [
  "Documentação anual do veículo regularizada",
  "Revisões e trocas de óleo inclusas",
  "Manutenções necessárias durante o contrato",
] as const;
