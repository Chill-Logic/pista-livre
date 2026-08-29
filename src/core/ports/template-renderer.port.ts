/**
 * Outbound port for merging a contract template body ({{variables}}) with the
 * concrete rental data. The domain builds the variables; the adapter decides
 * the templating engine (Handlebars today).
 */
export interface TemplateRenderer {
  merge(template: string, variables: Record<string, unknown>): string;
}
