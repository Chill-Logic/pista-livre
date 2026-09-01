import { ValidationError } from "@/core/shared/errors";
import type {
  ContractAssistant,
  ContractPersonalizeInput,
} from "@/core/ports/contract-assistant.port";

export interface GeminiConfig {
  apiKey: string;
  model: string;
  /** Guardrail: refuse inputs (html + instructions) larger than this. */
  maxInputChars: number;
}

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

/** Transient upstream statuses worth retrying (rate limit / overload / blip). */
const RETRYABLE = new Set([429, 500, 503]);
const MAX_ATTEMPTS = 3;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

/** Removes ```html … ``` fences a model sometimes wraps the output in. */
function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const fence = /^```(?:html)?\s*\n?([\s\S]*?)\n?```$/i.exec(trimmed);
  return (fence ? fence[1] : trimmed).trim();
}

/**
 * Normalizes model HTML to our contract vocabulary: no script/style, no inline
 * styles, no underline/hr/span/font, no empty paragraphs. Kills the "weird
 * underlines" and the black bar a model sometimes emits, and lets the PDF's own
 * stylesheet control spacing. Keeps semantic tags AND class attributes (the
 * `signatures`/`place-date` layout depends on them).
 */
function sanitizeContractHtml(raw: string): string {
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
 * Gemini (Google Generative Language REST API) adapter for `ContractAssistant`.
 * No SDK — a single `fetch` keeps deps flat and the key server-side. Disabled
 * (enabled=false) when GEMINI_API_KEY is empty, so the app runs without it.
 */
export class GeminiContractAssistant implements ContractAssistant {
  readonly enabled: boolean;

  constructor(private readonly config: GeminiConfig) {
    this.enabled = Boolean(config.apiKey);
  }

  async personalize(input: ContractPersonalizeInput): Promise<string> {
    if (!this.enabled) {
      throw new ValidationError(
        "Assistente de IA não configurado. Defina GEMINI_API_KEY para usar a personalização.",
      );
    }
    const html = input.html.trim();
    const instructions = input.instructions.trim();
    const isProposal = input.mode === "proposal";
    const noun = isProposal ? "a proposta" : "o contrato";
    if (!html) throw new ValidationError(`Não há ${noun} para personalizar.`);
    if (!instructions) {
      throw new ValidationError(`Descreva o que deve ser ajustado em ${noun}.`);
    }
    if (html.length + instructions.length > this.config.maxInputChars) {
      throw new ValidationError(
        `${isProposal ? "A proposta" : "O contrato"} é grande demais para a IA (limite de ${this.config.maxInputChars} caracteres). Ajuste manualmente ou reduza o texto.`,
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
      const text = await this.callGemini(PROPOSAL_SYSTEM, userText);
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

    const text = await this.callGemini(SYSTEM_INSTRUCTION, userText);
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

  /** One Gemini call with retry/backoff; returns the model text (fences stripped). */
  private async callGemini(
    systemInstruction: string,
    userText: string,
  ): Promise<string> {
    const url = `${ENDPOINT}/${encodeURIComponent(this.config.model)}:generateContent?key=${encodeURIComponent(this.config.apiKey)}`;
    const requestBody = JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: "user", parts: [{ text: userText }] }],
      generationConfig: { temperature: 0.1, topP: 0.9 },
    });

    // Retry transient upstream failures (overload/rate limit) with backoff.
    let res: Response | null = null;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: requestBody,
        });
      } catch {
        res = null; // network blip — treat as retryable
      }
      if (res?.ok) break;
      const retryable = !res || RETRYABLE.has(res.status);
      if (!retryable || attempt === MAX_ATTEMPTS) break;
      await sleep(700 * attempt); // 700ms, 1400ms
    }

    if (!res) {
      throw new ValidationError(
        "Não foi possível falar com a IA. Verifique a conexão e tente novamente.",
      );
    }
    if (!res.ok) {
      if (res.status === 503 || res.status === 429) {
        throw new ValidationError(
          "A IA está sobrecarregada no momento. Tente novamente em alguns instantes.",
        );
      }
      const detail = await res.text().catch(() => "");
      throw new ValidationError(
        `A IA recusou a solicitação (HTTP ${res.status}).${detail ? ` ${detail.slice(0, 200)}` : ""}`,
      );
    }

    const data = (await res.json().catch(() => null)) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
      promptFeedback?: { blockReason?: string };
    } | null;

    const blocked = data?.promptFeedback?.blockReason;
    if (blocked) {
      throw new ValidationError(`A IA bloqueou o conteúdo (${blocked}).`);
    }

    const text = (data?.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? "")
      .join("")
      .trim();

    if (!text) {
      throw new ValidationError("A IA não retornou uma resposta. Tente de novo.");
    }
    return stripCodeFence(text);
  }
}
