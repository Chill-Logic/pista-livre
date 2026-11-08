import type { ProposalTemplate } from "@/core/proposals/proposal.entity";
import type { CreateProposalTemplateInput } from "@/core/proposals/proposal.dto";
import { slugify } from "@/core/shared/slug";

export function toProposalTemplateDetail(t: ProposalTemplate) {
  return {
    id: t.id,
    name: t.name,
    slug: t.slug,
    version: t.version,
    active: t.active,
    bodyHtml: t.bodyHtml,
    clauses: t.clauses.map((c) => ({ key: c.key, label: c.label, html: c.html })),
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

/**
 * Body → core input, as the gestão form reads it: clauses `[{label, html}]`
 * (blank rows dropped; the key is generated from the label — never typed).
 */
export function readProposalTemplateBody(body: Record<string, unknown>): CreateProposalTemplateInput {
  const rows = Array.isArray(body.clauses) ? (body.clauses as Record<string, unknown>[]) : [];
  return {
    name: String(body.name ?? ""),
    bodyHtml: String(body.bodyHtml ?? ""),
    clauses: rows
      .map((r) => ({ label: String(r?.label ?? "").trim(), html: String(r?.html ?? "").trim() }))
      .filter((r) => r.label && r.html)
      .map((r) => ({ key: slugify(r.label), label: r.label, html: r.html })),
    active: body.active !== false,
  };
}
