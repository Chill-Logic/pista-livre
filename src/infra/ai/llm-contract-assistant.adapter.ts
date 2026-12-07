import { ValidationError } from "@/core/shared/errors";
import type {
  ContractAssistant,
  ContractPersonalizeInput,
} from "@/core/ports/contract-assistant.port";
import type { AiCallTrace, AiSessionType } from "@/core/ai-usage/ai-usage.entity";
import type { RecordAiUsageParams } from "@/core/ai-usage/ai-usage.service";
import { createLlmClient } from "./llm-client-factory";
import { stripCodeFence, type AiConfig } from "./llm-client";

/** Guardrail: refuse inputs (html + instructions) larger than this. */
const MAX_INPUT_CHARS = 24000;

const SYSTEM_INSTRUCTION = [
  "Você é um EDITOR CIRÚRGICO de contratos de locação de veículos no Brasil — NÃO um redator.",
  "Você recebe o TÍTULO (<h1>) e as CLÁUSULAS de um contrato — a qualificação das partes e o",
  "rodapé de assinaturas foram removidos e são reanexados automaticamente (não os gere). O",
  "título pode ser ajustado ao formato SE as instruções pedirem.",
  "Aplique EXCLUSIVAMENTE as instruções do operador. Onde uma instrução conflitar com o texto",
  "atual, a INSTRUÇÃO PREVALECE.",
  "Toda cláusula, frase ou trecho que as instruções NÃO mencionarem deve ser reproduzido IDÊNTICO",
  "— mesmas palavras, mesma ordem, mesma numeração, mesmas tags. Copie byte a byte.",
  "É PROIBIDO melhorar, resumir, reescrever, reordenar, mesclar, dividir, renumerar ou remover",
  "qualquer cláusula que não tenha sido pedida. Não toque no texto jurídico fora do pedido",
  "(obrigações, multas de trânsito, sinistros, seguro/franquia, vistorias, foro).",
  "NUNCA remova nem substitua subcláusulas ou itens existentes (ex.: 9.2) que a instrução não",
  "tenha revogado explicitamente. Se uma instrução parece substituir um trecho, ajuste APENAS",
  "aquele trecho e mantenha todos os demais itens; se precisar acrescentar algo novo, adicione",
  "um item novo em vez de sobrescrever um existente.",
  "Se as instruções nomeiam um formato/plano (ex.: Plano Fidelidade), reflita esse nome no título",
  "(<h1>) e no cabeçalho da cláusula de prazo — sem alterar o resto.",
  "Não invente dados, valores nem placeholders; preserve os dados já presentes.",
  "Mantenha a formatação: use apenas as tags já presentes (h2, p, strong, ul, li).",
  "NUNCA use sublinhado (<u>/text-decoration), <hr>, atributos style, spans, fontes, cores ou fundos,",
  "e não abra nem feche <article>, <body> ou <html>.",
  "Responda SOMENTE com o HTML final das cláusulas — sem comentários, sem markdown, sem cercas de código (```).",
].join(" ");

const PROPOSAL_SYSTEM = [
  "Você é um EDITOR CIRÚRGICO de PROPOSTAS de locação de veículos (documento de apresentação ao",
  "cliente) no Brasil — NÃO um redator.",
  "Aplique EXCLUSIVAMENTE as instruções do operador. Onde uma instrução conflitar com o texto",
  "atual, a INSTRUÇÃO PREVALECE.",
  "Todo trecho que as instruções NÃO mencionarem deve ser reproduzido IDÊNTICO — mesmas palavras,",
  "ordem e tags. Copie byte a byte.",
  "NUNCA remova nem substitua itens existentes que a instrução não tenha revogado; se precisar",
  "acrescentar algo, adicione um item novo em vez de sobrescrever.",
  "Não invente dados, valores nem placeholders; preserve os dados já presentes.",
  "Mantenha a formatação: use apenas as tags já presentes (h1, h2, p, strong, ul, li).",
  "NUNCA use sublinhado (<u>/text-decoration), <hr>, atributos style, spans, fontes, cores ou fundos,",
  "e não abra nem feche <article>, <body> ou <html>.",
  "Responda SOMENTE com o HTML final da proposta — sem comentários, sem markdown, sem cercas de código (```).",
].join(" ");

/**
 * Normalizes model HTML to our contract vocabulary: no script/style, no inline
 * styles, no underline/hr/span/font, no empty paragraphs. Kills the "weird
 * underlines" and the black bar a model sometimes emits, and lets the PDF's own
 * stylesheet control spacing. Keeps semantic tags AND class attributes (the
 * `signatures`/`place-date` layout depends on them).
 */
export function sanitizeContractHtml(raw: string): string {
  return raw
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<hr\b[^>]*\/?>/gi, "")
    .replace(/\sstyle\s*=\s*"[^"]*"/gi, "")
    .replace(/\sstyle\s*=\s*'[^']*'/gi, "")
    .replace(/<\/?(u|span|font)\b[^>]*>/gi, "")
    .replace(/<p>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, "")
    .trim();
}

/**
 * Carves the contract (already WITHOUT signatures — those live outside the
 * editor) into three zones:
 * - TITLE (editable): the <h1> — the model may adjust it to the format.
 * - PREAMBLE (fixed): the party qualification — from after </h1> to the 1st <h2>.
 * - CLAUSES (editable): from the 1st <h2> onward.
 * TITLE + CLAUSES go to the model; PREAMBLE is re-inserted verbatim between them.
 */
function splitForAI(html: string): {
  title: string;
  preamble: string;
  clauses: string;
} {
  let before = html;
  let clauses = "";
  const h2 = /<h2\b/i.exec(html);
  if (h2) {
    before = html.slice(0, h2.index);
    clauses = html.slice(h2.index);
  }
  let title = "";
  let preamble = before;
  const h1 = /<\/h1>/i.exec(before);
  if (h1) {
    const end = h1.index + h1[0].length;
    title = before.slice(0, end);
    preamble = before.slice(end);
  }
  return { title, preamble, clauses };
}

/**
 * `ContractAssistant` over the LLM chosen in Empresa › Integrações (Anthropic,
 * OpenAI or Gemini). The provider, model and key are read from the DB on every
 * call, so a change there applies at once, without a deploy. No integration =
 * the feature is off and the app runs normally.
 */
export class LlmContractAssistant implements ContractAssistant {
  constructor(
    private readonly resolveConfig: () => Promise<AiConfig | null>,
    /** Best-effort tokens/cost capture (never throws). */
    private readonly recordUsage: (params: RecordAiUsageParams) => Promise<void>,
  ) {}

  async isEnabled(): Promise<boolean> {
    return (await this.resolveConfig()) !== null;
  }

  async testConnection(trace: AiCallTrace): Promise<string> {
    const config = await this.resolveConfig();
    if (!config) throw new ValidationError("Configure a IA antes de testar.");
    await this.call(config, "connection_test", trace, "Responda somente com a palavra OK.", "Teste de conexão.");
    return `Conexão OK — ${config.model} respondeu.`;
  }

  async review(input: { system: string; user: string; trace: AiCallTrace }): Promise<string | null> {
    const config = await this.resolveConfig();
    if (!config) return null;
    return this.call(config, "contract_review", input.trace, input.system, input.user);
  }

  async personalize(input: ContractPersonalizeInput): Promise<string> {
    const config = await this.resolveConfig();
    if (!config) {
      throw new ValidationError(
        "Assistente de IA não configurado. Configure em Empresa › Integrações › Inteligência artificial.",
      );
    }
    const sessionType: AiSessionType =
      input.mode === "proposal" ? "proposal_personalize" : "contract_personalize";
    const html = input.html.trim();
    const instructions = input.instructions.trim();
    const isProposal = input.mode === "proposal";
    const noun = isProposal ? "a proposta" : "o contrato";
    if (!html) throw new ValidationError(`Não há ${noun} para personalizar.`);
    if (!instructions) {
      throw new ValidationError(`Descreva o que deve ser ajustado em ${noun}.`);
    }
    if (html.length + instructions.length > MAX_INPUT_CHARS) {
      throw new ValidationError(
        `${isProposal ? "A proposta" : "O contrato"} é grande demais para a IA (limite de ${MAX_INPUT_CHARS} caracteres). Ajuste manualmente ou reduza o texto.`,
      );
    }

    // Proposal: no fixed zones — the whole document is edited (minimal-diff).
    if (isProposal) {
      const userText = [
        input.context ? `CONTEXTO:\n${input.context}\n` : "",
        "INSTRUÇÕES DO OPERADOR (acordos/ajustes a aplicar):",
        instructions,
        "",
        "PROPOSTA (HTML). Aplique SOMENTE as instruções acima; copie o restante IDÊNTICO:",
        html,
      ]
        .filter(Boolean)
        .join("\n");
      const text = await this.call(config, sessionType, input.trace, PROPOSAL_SYSTEM, userText);
      return sanitizeContractHtml(text)
        .replace(/^\s*<(article|body|html)\b[^>]*>/gi, "")
        .replace(/<\/(article|body|html)>\s*$/gi, "")
        .trim();
    }

    // Contract: protect the fixed zones — the model sees only TÍTULO + CLÁUSULAS;
    // the party qualification (preamble) is re-inserted verbatim afterwards.
    const { title, preamble, clauses } = splitForAI(html);
    const editable = [title, clauses].filter(Boolean).join("\n");
    const userText = [
      input.context ? `CONTEXTO:\n${input.context}\n` : "",
      "INSTRUÇÕES DO OPERADOR (acordos/ajustes a aplicar):",
      instructions,
      "",
      "TÍTULO + CLÁUSULAS DO CONTRATO (HTML). Aplique SOMENTE as instruções acima;",
      "copie o restante IDÊNTICO. A qualificação das partes e as assinaturas foram",
      "removidas e são reanexadas automaticamente — não as gere:",
      editable,
    ]
      .filter(Boolean)
      .join("\n");

    const text = await this.call(config, sessionType, input.trace, SYSTEM_INSTRUCTION, userText);
    const out = sanitizeContractHtml(text)
      .replace(/^\s*<(article|body|html)\b[^>]*>/gi, "")
      .replace(/<\/(article|body|html)>\s*$/gi, "")
      .trim();
    // Re-insert the untouched party qualification between the (edited) title and
    // the (edited) clauses. Split the model output at its first <h2> the same way.
    const h2 = /<h2\b/i.exec(out);
    const aiTitle = h2 ? out.slice(0, h2.index).trim() : title;
    const aiClauses = h2 ? out.slice(h2.index).trim() : out;
    return [aiTitle, preamble, aiClauses].filter(Boolean).join("\n");
  }

  /**
   * One model call. Its tokens/cost are recorded BEFORE judging the answer: a
   * refused or cut-short call was billed all the same. Then an empty, refused
   * or truncated answer becomes an error; code fences are stripped.
   */
  private async call(
    config: AiConfig,
    sessionType: AiSessionType,
    trace: AiCallTrace,
    system: string,
    user: string,
  ): Promise<string> {
    const result = await createLlmClient(config).complete(system, user);
    await this.recordUsage({ trace, sessionType, provider: config.provider, usage: result.usage });
    if (result.stopReason === "refusal") {
      throw new ValidationError("A IA recusou o pedido. Reescreva as instruções e tente de novo.");
    }
    if (result.stopReason === "max_tokens") {
      throw new ValidationError("A resposta da IA ficou longa demais e veio cortada. Tente um texto menor.");
    }
    if (!result.text) {
      throw new ValidationError("A IA não retornou uma resposta. Tente de novo.");
    }
    return stripCodeFence(result.text);
  }
}
