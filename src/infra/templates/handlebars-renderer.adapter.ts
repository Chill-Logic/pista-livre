import Handlebars from "handlebars";
import type { TemplateRenderer } from "@/core/ports/template-renderer.port";

/**
 * Handlebars-backed renderer. Values are pre-formatted strings from the domain,
 * so no formatting helpers are needed. HTML escaping stays on for `{{var}}` to
 * keep customer-supplied text safe; the caução clause is assembled into the
 * body before merging, so it needs no triple-stache.
 */
export class HandlebarsRenderer implements TemplateRenderer {
  merge(template: string, variables: Record<string, unknown>): string {
    const compiled = Handlebars.compile(template, { noEscape: false });
    return compiled(variables);
  }
}
