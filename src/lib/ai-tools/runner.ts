import type { AiToolContext } from "@/core/ai-tools/ai-tool.entity";
import { isDomainError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { aiToolByName } from "./catalog";

export interface AiToolOutcome {
  ok: boolean;
  /** The tool's result (or null on failure) — audited and sent back. */
  result: unknown;
  /** What goes back to the model: the result as JSON, or the error in words. */
  content: string;
}

export interface AiToolRequestMeta {
  grantId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * Runs one tool call for a person: refuses a tool they aren't granted (the
 * model only sees granted tools, but the check stays here), runs it, and
 * audits it IN FULL — input, output, error, who, through which app, from where.
 * Never throws: a failure becomes an error the model can read and fix.
 */
export async function runAiTool(
  name: string,
  input: unknown,
  ctx: AiToolContext,
  allowed: ReadonlySet<string>,
  meta: AiToolRequestMeta = {},
): Promise<AiToolOutcome> {
  const started = Date.now();
  const tool = aiToolByName(name);
  let outcome: AiToolOutcome;
  if (!tool || !allowed.has(name) || !tool.channels.includes(ctx.channel)) {
    outcome = { ok: false, result: null, content: `Sem permissão para a ferramenta "${name}".` };
  } else {
    try {
      const result = await tool.run(input, ctx);
      outcome = { ok: true, result, content: JSON.stringify(result) };
    } catch (error) {
      const message = isDomainError(error) ? error.message : "Falha ao executar a ferramenta.";
      if (!isDomainError(error)) console.error(`[ai-tools] ${name}`, error);
      outcome = { ok: false, result: null, content: message };
    }
  }
  await container.aiPermissions.audit({
    channel: ctx.channel,
    method: "tools/call",
    tool: name,
    userId: ctx.userId,
    clientId: ctx.clientId,
    grantId: meta.grantId ?? null,
    ip: meta.ip ?? null,
    userAgent: meta.userAgent ?? null,
    input,
    output: outcome.ok ? outcome.result : null,
    ok: outcome.ok,
    error: outcome.ok ? null : outcome.content,
    durationMs: Date.now() - started,
  });
  return outcome;
}
