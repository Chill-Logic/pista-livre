import type { AiToolContext } from "@/core/ai-tools/ai-tool.entity";
import { isDomainError, isNotFoundError } from "@/core/shared/errors";
import { notFoundLabel } from "@/lib/labels";
import { container } from "@/infra/container";
import type { AgentAttachment } from "@/infra/ai/agent/agent";
import { type AiPendingActionView, proposeAction } from "./actions";
import { loadToolFiles } from "./attachments";
import { aiToolByName } from "./catalog";
import { TOOL_FILES_KEY } from "./shared";

export interface AiToolOutcome {
  ok: boolean;
  /** The tool's result (or null on failure) — audited and sent back. */
  result: unknown;
  /** What goes back to the model: the result as JSON, or the error in words. */
  content: string;
  /** A write tool only proposed: the chat shows it with "Confirmar". */
  pendingAction?: AiPendingActionView;
  /** Stored files the tool handed over for the model to SEE (images/PDFs). */
  files?: AgentAttachment[];
}


function splitFiles(result: unknown): { result: unknown; ids: string[] } {
  if (!result || typeof result !== "object" || !(TOOL_FILES_KEY in result)) return { result, ids: [] };
  const { [TOOL_FILES_KEY]: raw, ...rest } = result as Record<string, unknown>;
  const ids = Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
  return { result: rest, ids };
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
      if (tool.kind === "write") {
        // Never runs here: proposes, and waits for the person's "sim".
        const proposal = await tool.prepare(input, ctx);
        const { action, token } = await proposeAction(tool, input, proposal, ctx, meta);
        const preview = { resumo: action.summary, detalhes: action.details, expira_em: action.expiresAt };
        const sent = token
          ? {
              nada_foi_gravado_ainda: true,
              previa: preview,
              token_de_confirmacao: token,
              instrucao:
                "Mostre esta prévia à pessoa e pergunte se pode fazer. Só depois de um \"sim\" explícito dela, chame confirmar_acao com este token. Se ela não confirmar, não chame.",
            }
          : {
              nada_foi_gravado_ainda: true,
              acao_pendente: { id: action.id, ...preview },
              instrucao:
                ctx.surface === "whatsapp"
                  ? "Aqui não há botões: mostre à pessoa, em poucas linhas, o que será feito e pergunte se pode fazer. Quando ela aprovar (na próxima mensagem), a ação aparece na lista de aguardando aprovação; não diga que já foi feito."
                  : "A tela mostra esta ação com os botões Confirmar e Cancelar. Diga à pessoa o que será feito e que ela precisa confirmar; não diga que já foi feito.",
            };
        outcome = {
          ok: true,
          // The token is a secret (it would let anyone confirm): never in the audit.
          result: token ? { ...sent, token_de_confirmacao: "***", acao: action.id } : sent,
          content: JSON.stringify(sent),
          pendingAction: action,
        };
      } else {
        const { result: raw, ids } = splitFiles(await tool.run(input, ctx));
        const { files, skipped } = await loadToolFiles(ids);
        const result =
          ids.length && raw && typeof raw === "object"
            ? {
                ...(raw as object),
                arquivos_que_voce_esta_vendo: files.map((f) => f.filename),
                ...(skipped.length ? { arquivos_que_nao_deu_para_abrir: skipped } : {}),
              }
            : raw;
        outcome = {
          ok: true,
          result: tool.auditRedact ? tool.auditRedact(result) : result,
          content: JSON.stringify(result),
          ...(files.length ? { files } : {}),
        };
      }
    } catch (error) {
      const message = isNotFoundError(error)
        ? [notFoundLabel(error.entity), (error as { hint?: string }).hint].filter(Boolean).join(". ")
        : isDomainError(error)
          ? error.message
          : "Falha ao executar a ferramenta.";
      if (!isDomainError(error)) console.error(`[ai-tools] ${name}`, error);
      outcome = { ok: false, result: null, content: message };
    }
  }
  await container.aiPermissions.audit({
    channel: ctx.channel,
    method: (tool?.kind !== "write" && tool?.auditMethod) || "tools/call",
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
