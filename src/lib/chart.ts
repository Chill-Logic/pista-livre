/** Categorical palette for dashboard charts — readable in light and dark. */
export const CHART_COLORS = [
  "#E4141B", // brand red
  "#F59E0B", // amber
  "#10B981", // emerald
  "#3B82F6", // blue
  "#8B5CF6", // violet
  "#EC4899", // pink
  "#0EA5E9", // sky
  "#64748B", // slate
];

export function colorAt(i: number): string {
  return CHART_COLORS[i % CHART_COLORS.length];
}
