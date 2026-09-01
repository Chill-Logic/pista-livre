/**
 * Categorical palette for dashboard charts. Validado (6 checks do guia de
 * dataviz) em claro E escuro — legível nas duas superfícies. Ordem fixa (nunca
 * cicla hue novo; a 7ª série vira "Outro"/facet). Vermelho da marca é o slot 1.
 */
export const CHART_COLORS = [
  "#E4141B", // vermelho (marca)
  "#2563EB", // azul
  "#059669", // esmeralda
  "#7C3AED", // violeta
  "#D97706", // âmbar
  "#DB2777", // rosa
];

export function colorAt(i: number): string {
  return CHART_COLORS[i % CHART_COLORS.length];
}

/** Status da frota — paleta de ESTADO (reservada), não categórica. */
export const FLEET_STATUS_COLORS: Record<string, string> = {
  AVAILABLE: "#059669",
  RENTED: "#2563EB",
  MAINTENANCE: "#D97706",
  INACTIVE: "#94A3B8",
};
