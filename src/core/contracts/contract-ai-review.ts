/**
 * The AI layer of the contract review (on top of the fixed rules in
 * contract-review.ts): incoherences anywhere in the text and legal problems in
 * what was CHANGED from the template. Pure: the prompt, the parsing of the
 * answer and the rules of what blocks. The call itself is the assistant port's.
 *
 * Decisions of the owner (07/12/2026, after LOC-ELEDGQ6M):
 * - a HIGH finding blocks until someone writes a justification (recorded with
 *   who and when); a LOW one is a warning;
 * - the AI must quote the exact excerpt — a finding whose quote is not in the
 *   text is dropped (the model inventing problems would block good contracts);
 * - AI off or failing does not block: the fixed rules already hold the worst.
 */

export type AiFindingKind = "coherence" | "legal";
export type AiFindingSeverity = "high" | "low";

export interface AiFinding {
  /** Stable for the same kind + excerpt, so a justification survives a re-run. */
  id: string;
  kind: AiFindingKind;
  severity: AiFindingSeverity;
  /** The excerpt, exactly as in the contract. */
  quote: string;
  problem: string;
  suggestion: string | null;
}

export interface AiDismissal {
  findingId: string;
  reason: string;
  byUserId?: string | null;
  at?: string;
}

/** What the review by AI says about one text. */
export interface AiReviewResult {
  /** off = no AI configured; failed = the call broke (does not block). */
  status: "ok" | "off" | "failed";
  findings: AiFinding[];
  /** Why it failed, for the screen. */
  message?: string;
}

/** A justification must say something (not "ok"). */
export const MIN_DISMISSAL_LENGTH = 10;

/** FNV-1a 32 bits, in base 36. */
function fnv(value: string, seed = 0x811c9dc5): string {
  let hash = seed;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** Two seeds = a 64-bit-ish key (cache and ids; no crypto needed). */
export function textKey(value: string): string {
  return `${fnv(value)}${fnv(value, 0x01000193)}`;
}

/** For comparing excerpts: lowercase, one space, straight quotes, no dash variants. */
export function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[“”«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Paragraphs of the contract that are NOT in the template's draft for the same
 * rental: the hand/AI edits, where the legal risk of THIS contract lives (the
 * template is reviewed once, by the lawyer).
 */
export function changedParagraphs(templateText: string, text: string): string[] {
  const base = new Set(
    templateText
      .split(/\n+/)
      .map(normalizeForMatch)
      .filter(Boolean),
  );
  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !base.has(normalizeForMatch(line)));
}

export const AI_REVIEW_SYSTEM = [
  "Você revisa contratos de locação de veículos de uma locadora brasileira antes de irem para assinatura.",
  "Responda SOMENTE com JSON, sem texto fora dele, no formato:",
  '{"findings":[{"kind":"coherence"|"legal","severity":"high"|"low","quote":"trecho copiado","problem":"o que está errado","suggestion":"como corrigir"}]}',
  "Sem problemas: {\"findings\":[]}.",
  "",
  "kind \"coherence\" — procure no CONTRATO INTEIRO:",
  "- cláusulas que se contradizem; referência a cláusula que não existe ou que trata de outro assunto;",
  "- valor, periodicidade, prazo, datas, caução ou forma de pagamento diferentes do COMBINADO informado;",
  "- valor por extenso diferente do número; nome, CPF, placa ou veículo de outra pessoa/outro veículo;",
  "- texto provisório, dado em branco, frase cortada, partes trocadas (LOCADORA × LOCATÁRIO), erro que muda o sentido.",
  "kind \"legal\" — SOMENTE nos TRECHOS ALTERADOS listados (o texto-base já foi revisado por advogado):",
  "- cláusula abusiva ou nula (Código de Defesa do Consumidor art. 51, Código Civil), penalidade desproporcional,",
  "  renúncia de direito, retomada do veículo sem via legal, obrigação ilegal ou impossível, contradição com a lei.",
  "",
  "severity \"high\": o contrato sairia errado ou com cláusula juridicamente arriscada. \"low\": melhoria, não impede.",
  "\"quote\": copie o trecho EXATAMENTE como está no contrato (até 200 caracteres), sem reescrever.",
  "Não aponte estilo, gosto, formatação ou o que já está certo. Escreva problem e suggestion em português, curtos.",
].join("\n");

export function aiReviewUserPrompt(input: {
  text: string;
  /** The rental's terms ("o combinado"), as label: value lines. */
  agreed: { label: string; value: string }[];
  changed: string[];
}): string {
  return [
    "COMBINADO NA LOCAÇÃO:",
    ...input.agreed.map((item) => `- ${item.label}: ${item.value}`),
    "",
    "TRECHOS ALTERADOS EM RELAÇÃO AO MODELO (revisão jurídica só aqui):",
    ...(input.changed.length ? input.changed.map((p) => `- ${p}`) : ["(nenhum — não faça revisão jurídica)"]),
    "",
    "CONTRATO:",
    input.text,
  ].join("\n");
}

/** The first {...} block of the answer (models sometimes wrap it in prose or fences). */
function extractJson(raw: string): unknown {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/**
 * The model's answer → findings we trust: valid shape, a quote that IS in the
 * text (normalized), legal ones only over changed paragraphs, deduplicated.
 * Unreadable answer → null (the caller treats it as a failed review).
 */
export function parseAiFindings(raw: string, text: string, changed: string[]): AiFinding[] | null {
  const json = extractJson(raw) as { findings?: unknown } | null;
  if (!json || !Array.isArray(json.findings)) return null;
  const haystack = normalizeForMatch(text);
  const changedText = normalizeForMatch(changed.join("\n"));
  const out = new Map<string, AiFinding>();
  for (const item of json.findings as Record<string, unknown>[]) {
    const kind = item?.kind === "legal" ? "legal" : item?.kind === "coherence" ? "coherence" : null;
    const quote = str(item?.quote).replace(/^["']|["']$/g, "").slice(0, 300);
    const problem = str(item?.problem);
    if (!kind || !quote || !problem) continue;
    const needle = normalizeForMatch(quote);
    if (!haystack.includes(needle)) continue;
    if (kind === "legal" && !changedText.includes(needle)) continue;
    const id = textKey(`${kind}|${needle}`);
    if (out.has(id)) continue;
    out.set(id, {
      id,
      kind,
      severity: item?.severity === "low" ? "low" : "high",
      quote,
      problem: problem.slice(0, 500),
      suggestion: str(item?.suggestion).slice(0, 500) || null,
    });
  }
  return [...out.values()];
}

/** Justifications that count: for a finding that exists, with real text. */
export function validDismissals(findings: AiFinding[], dismissals: AiDismissal[] | undefined): AiDismissal[] {
  const ids = new Set(findings.map((f) => f.id));
  const seen = new Set<string>();
  return (dismissals ?? []).filter((d) => {
    const ok =
      ids.has(d.findingId) &&
      d.reason.trim().length >= MIN_DISMISSAL_LENGTH &&
      !seen.has(d.findingId);
    if (ok) seen.add(d.findingId);
    return ok;
  });
}

/** HIGH findings still without a justification: these block. */
export function unresolvedFindings(findings: AiFinding[], dismissals: AiDismissal[] | undefined): AiFinding[] {
  const justified = new Set(validDismissals(findings, dismissals).map((d) => d.findingId));
  return findings.filter((f) => f.severity === "high" && !justified.has(f.id));
}

/** One line per finding, for messages and the contract's recorded warnings. */
export function findingLine(finding: AiFinding, reason?: string): string {
  const base = `IA (${finding.kind === "legal" ? "jurídico" : "coerência"}): ${finding.problem} — trecho "${finding.quote}"`;
  return reason ? `${base} · justificativa: ${reason.trim()}` : base;
}
