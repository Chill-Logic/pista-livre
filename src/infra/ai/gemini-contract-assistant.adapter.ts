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
  "Você é um assistente jurídico que edita contratos de locação de veículos no Brasil.",
  "Recebe um contrato em HTML e instruções do operador (acordos/ajustes feitos com o cliente).",
  "Reescreva o contrato aplicando as instruções, mantendo o tom jurídico formal e TODOS os",
  "dados já presentes (nomes, valores, datas, cláusulas).",
  "NÃO invente dados, valores ou placeholders; se uma instrução for ambígua, seja conservador.",
  "PRESERVE EXATAMENTE a estrutura, as tags e as classes HTML do documento, mantendo o mesmo",
  "espaçamento e a mesma hierarquia — altere apenas o texto necessário.",
  "Você recebe APENAS as cláusulas: o cabeçalho (qualificação das partes) e o rodapé (assinaturas)",
  "foram removidos e são reanexados automaticamente — não os gere, e não abra nem feche <article>, <body> ou <html>.",
  "Use SOMENTE as tags já presentes (h1, h2, p, strong, ul, li).",
  "NUNCA use sublinhado (tag <u> ou text-decoration), linhas horizontais (<hr>), atributos style,",
  "spans, fontes, cores ou fundos.",
  "Responda SOMENTE com o HTML final do contrato — sem comentários, sem markdown, sem cercas de código (```).",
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
 * Carves the contract into three zones so the AI only rewrites the clauses:
 * - HEAD (fixed): title + party qualification — everything before the 1st <h2>.
 * - BODY (AI-editable): the clauses — from the 1st <h2> up to the signatures.
 * - TAIL (fixed): `<div class="signatures">…` to the end (always last, side by side).
 * HEAD and TAIL are re-attached verbatim; only BODY goes to the model.
 */
function splitContract(html: string): {
  head: string;
  body: string;
  tail: string;
} {
  let rest = html;
  let tail = "";
  const sig = /<div\s+class\s*=\s*["']signatures["']/i.exec(rest);
  if (sig) {
    tail = rest.slice(sig.index);
    rest = rest.slice(0, sig.index);
  }
  let head = "";
  let body = rest;
  const h2 = /<h2\b/i.exec(rest);
  if (h2) {
    head = rest.slice(0, h2.index);
    body = rest.slice(h2.index);
  }
  return { head, body, tail };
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
    if (!html) throw new ValidationError("Não há contrato para personalizar.");
    if (!instructions) {
      throw new ValidationError("Descreva o que deve ser ajustado no contrato.");
    }
    if (html.length + instructions.length > this.config.maxInputChars) {
      throw new ValidationError(
        `O contrato é grande demais para a IA (limite de ${this.config.maxInputChars} caracteres). Ajuste manualmente ou reduza o texto.`,
      );
    }

    // Protect the fixed zones: rewrite ONLY the clauses, re-attach head + tail.
    const { head, body, tail } = splitContract(html);

    const userText = [
      input.context ? `CONTEXTO:\n${input.context}\n` : "",
      "INSTRUÇÕES DO OPERADOR (acordos/ajustes a aplicar):",
      instructions,
      "",
      "CLÁUSULAS DO CONTRATO (HTML — o CABEÇALHO com a qualificação das partes e o",
      "RODAPÉ de assinaturas foram removidos e são re-anexados automaticamente; NÃO",
      "os gere, edite apenas as cláusulas abaixo):",
      body,
    ]
      .filter(Boolean)
      .join("\n");

    const url = `${ENDPOINT}/${encodeURIComponent(this.config.model)}:generateContent?key=${encodeURIComponent(this.config.apiKey)}`;
    const requestBody = JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
      contents: [{ role: "user", parts: [{ text: userText }] }],
      generationConfig: { temperature: 0.2, topP: 0.9 },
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
      throw new ValidationError("A IA não retornou um contrato. Tente de novo.");
    }
    // Re-attach the untouched head + tail; drop any stray wrapper tags the model
    // may have added around the clauses so they don't break the assembly.
    const clauses = sanitizeContractHtml(stripCodeFence(text))
      .replace(/^\s*<(article|body|html)\b[^>]*>/gi, "")
      .replace(/<\/(article|body|html)>\s*$/gi, "")
      .trim();
    return [head, clauses, tail].filter(Boolean).join("\n");
  }
}
