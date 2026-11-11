import { NextResponse } from "next/server";
import type { AiUsageOrigin } from "@/core/ai-usage/ai-usage.entity";
import type { AiToolDocument } from "@/core/ai-tools/ai-tool.entity";
import { ValidationError } from "@/core/shared/errors";
import { runAgent } from "@/infra/ai/agent/run-agent";
import type { AgentHistoryItem } from "@/infra/ai/agent/agent";
import { sanitizeContractHtml } from "@/infra/ai/llm-contract-assistant.adapter";
import { container } from "@/infra/container";
import type { AiPendingActionView } from "@/lib/ai-tools/actions";
import { runAiTool } from "@/lib/ai-tools/runner";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { requestMeta } from "@/lib/oauth/http";
import { readVersion, toContractDraftDto } from "@/app/api/v1/contract-drafts/contract-draft-dto";

export const OPTIONS = preflight;

const MAX_HISTORY = 20;
const MAX_HTML = 60_000;

function systemPrompt(mode: AiToolDocument["mode"]): string {
  const doc =
    mode === "contract"
      ? "o CONTRATO de locação"
      : mode === "partner_contract"
        ? "o CONTRATO DE PARCEIRO (investimento em frota ou administração de veículos)"
        : "a PROPOSTA de locação";
  return [
    `Você é o assistente de IA de uma locadora de veículos (motos, para motofrete), ajudando a equipe a ajustar ${doc} aberto no editor, em português do Brasil.`,
    "Você tem ferramentas para LER dados do sistema (cadastros, financeiro, operação, comercial, painel) e para EDITAR o rascunho aberto. O rascunho não é salvo por você: a pessoa revisa e salva.",
    "Para achar um dado, encadeie: buscar (nome, placa, código, período, situação) → ver (detalhe pelo id) → histórico. Valores e totais em dinheiro vêm prontos das ferramentas: repasse, nunca some nem calcule.",
    "Se nenhuma ferramenta responder ao que a pessoa pediu, chame registrar_pergunta_sem_resposta com a pergunta e o motivo antes de responder.",
    "Ferramentas de escrita (se você as tiver) NÃO gravam: criam uma ação pendente que a pessoa confirma no botão Confirmar da tela. Diga o que será feito e que falta confirmar; nunca diga que já foi feito.",
    "Antes de editar, leia o documento (ler_documento). Edite com trechos pequenos e exatos (substituir_trecho, inserir_trecho, remover_trecho); reescreva o documento inteiro só se o pedido mudar o texto todo.",
    "Mude SOMENTE o que foi pedido: copie o resto idêntico. Não invente valores, datas ou cláusulas — se faltar um dado, busque com as ferramentas ou pergunte.",
    mode === "proposal"
      ? "Mantenha o tom de apresentação comercial ao cliente."
      : "Não altere a qualificação das partes nem o bloco de assinaturas, a menos que a pessoa peça explicitamente. Mantenha a linguagem jurídica, clara e formal.",
    ...(mode === "partner_contract"
      ? [
          "Os termos (tipo, aporte, base e percentual, taxa, dia do repasse, vigência, veículos) vêm do cadastro do contrato: se a pessoa pedir para mudar um termo, ajuste o texto e lembre que o cadastro do contrato também precisa ser atualizado na tela do contrato.",
          "O repasse ao parceiro é sempre feito por fora: o sistema nunca paga ninguém.",
        ]
      : []),
    "Use só as tags já presentes (h1, h2, p, strong, ul, li); nada de estilos, sublinhado ou <hr>.",
    "Responda curto: diga o que mudou (ou o que encontrou) em uma ou duas frases. Nunca cole o HTML na resposta.",
    "O sistema nunca movimenta dinheiro (pix, transferência, boleto): isso é sempre por fora.",
  ].join("\n");
}

function readHistory(value: unknown): AgentHistoryItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (h): h is { role: string; content: string } =>
        typeof h === "object" && h !== null && typeof (h as { content?: unknown }).content === "string",
    )
    .map((h) => ({ role: h.role === "assistant" ? ("assistant" as const) : ("user" as const), text: h.content.slice(0, 4000) }))
    .slice(-MAX_HISTORY);
}

/**
 * POST /api/v1/ai/chat {mode (contract|proposal), html, history[{role,
 * content}], message, rentalId?, leadId?, draftId?, version?} → {reply, html,
 * changed, steps[{tool, title, ok}], actions[{id, tool, title, summary,
 * details, expiresAt}], stopReason, draft|null}. With `draftId` (a rental
 * contract saved on the server): the editor's text is saved first (409 if
 * the draft changed elsewhere since `version`) and the agent's changes are
 * saved too, as the chat — `draft` carries the new version. The agent reads
 * data and edits the open document with the person's tools (Permissões da
 * IA); without `draftId` the document is never saved. Write tools only propose:
 * each becomes an `action` the screen confirms (POST /ai/actions/:id/confirm). Every model round
 * goes to Uso da IA; every tool call and the message itself to the audit.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const started = Date.now();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const mode: AiToolDocument["mode"] =
    body.mode === "proposal" ? "proposal" : body.mode === "partner_contract" ? "partner_contract" : "contract";
  const message = typeof body.message === "string" ? body.message.trim().slice(0, 4000) : "";
  const draftId = mode === "contract" && typeof body.draftId === "string" && body.draftId ? body.draftId : null;
  let html = typeof body.html === "string" ? body.html : "";
  if (!message) throw new ValidationError("Escreva uma mensagem", { message: "Escreva uma mensagem" });
  if (!html.trim()) throw new ValidationError("Não há documento aberto.");
  if (html.length > MAX_HTML) throw new ValidationError("O documento é grande demais para a IA.");

  // A saved draft: what the editor shows is saved first (409 if someone else
  // saved since), and the agent works on the saved text.
  let draft = draftId
    ? await container.contractDrafts.save(draftId, html, readVersion(body), { via: "editor", userId: staff.id })
    : null;
  if (draft) html = draft.html;

  const config = await container.resolveAiConfig();
  if (!config) {
    throw new ValidationError("A IA não está configurada. Peça ao administrador para configurar em Empresa › Integrações.");
  }
  const tools = await container.aiPermissions.effectiveTools(staff.id, staff.role, "chat");
  if (tools.length === 0) throw new ValidationError("Você não tem ferramentas de IA liberadas. Fale com o administrador.");
  const allowed = new Set(tools.map((t) => t.name));

  const partnerContractId =
    mode === "partner_contract" && typeof body.partnerContractId === "string" && body.partnerContractId
      ? body.partnerContractId
      : null;
  if (mode === "partner_contract") {
    if (!partnerContractId) throw new ValidationError("Informe o contrato de parceiro.");
    await container.partners.getContract(partnerContractId); // 404
  }
  const rentalId = typeof body.rentalId === "string" && body.rentalId ? body.rentalId : null;
  const leadId = typeof body.leadId === "string" && body.leadId ? body.leadId : null;
  const origin: AiUsageOrigin = partnerContractId
    ? { type: "PARTNER_CONTRACT", id: partnerContractId }
    : rentalId
    ? { type: "RENTAL", id: rentalId }
    : leadId
      ? { type: "LEAD", id: leadId }
      : mode === "contract"
        ? { type: "CONTRACT_DRAFT", id: null }
        : { type: "PROPOSAL_DRAFT", id: null };
  const document: AiToolDocument = { mode, html, ...(draft ? { draftId: draft.id } : {}) };
  const actions: AiPendingActionView[] = [];
  const ctx = { channel: "chat" as const, userId: staff.id, clientId: null, document };
  const meta = requestMeta(req);
  const context = [
    partnerContractId && `Contrato de parceiro aberto: id ${partnerContractId} (use ver_contrato_de_parceiro se tiver).`,
    rentalId && `Locação aberta: id ${rentalId}.`,
    draft && `O contrato aberto no editor é o rascunho ${draft.id}: edite-o sem passar rascunho_id.`,
    leadId && `Lead de origem: id ${leadId}.`,
  ]
    .filter(Boolean)
    .join(" ");

  const result = await runAgent(config, {
    system: systemPrompt(mode) + (context ? `\n${context}` : ""),
    history: readHistory(body.history),
    message,
    tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
    execute: async (name, input) => {
      const outcome = await runAiTool(name, input, ctx, allowed, meta);
      if (outcome.pendingAction) actions.push(outcome.pendingAction);
      return outcome;
    },
    onUsage: (usage) =>
      container.aiUsage.record({
        trace: { userId: staff.id, origin },
        sessionType:
          mode === "contract" ? "contract_chat" : mode === "partner_contract" ? "partner_contract_chat" : "proposal_chat",
        provider: config.provider,
        usage,
      }),
  });

  const finalHtml = document.html === html ? html : sanitizeContractHtml(document.html);
  if (draft && finalHtml !== html) {
    draft = await container.contractDrafts.save(draft.id, finalHtml, draft.version, { via: "chat", userId: staff.id });
  }
  const titles = new Map(tools.map((t) => [t.name, t.title]));
  const reply =
    result.reply ||
    (result.stopReason === "refusal"
      ? "A IA recusou este pedido. Reescreva e tente de novo."
      : result.stopReason === "max_steps"
        ? "Parei depois de muitos passos. Veja o que já mudou e peça o próximo ajuste."
        : result.stopReason === "max_tokens"
          ? "A resposta ficou longa demais. Peça o ajuste em partes menores."
          : "Pronto.");
  const response = {
    reply,
    html: finalHtml,
    changed: finalHtml !== html,
    steps: result.steps.map((s) => ({ tool: s.tool, title: titles.get(s.tool) ?? s.tool, ok: s.ok })),
    actions: actions.map((a) => ({ ...a, title: titles.get(a.tool) ?? a.tool })),
    stopReason: result.stopReason,
    draft: draft ? toContractDraftDto(draft) : null,
  };
  await container.aiPermissions.audit({
    channel: "chat",
    method: "message",
    userId: staff.id,
    ...meta,
    input: { mode, message, rentalId, leadId, partnerContractId },
    output: {
      reply: response.reply,
      changed: response.changed,
      steps: response.steps,
      actions: response.actions.map((a) => ({ id: a.id, tool: a.tool, summary: a.summary })),
      stopReason: response.stopReason,
    },
    ok: true,
    durationMs: Date.now() - started,
  });
  return NextResponse.json(response);
});
