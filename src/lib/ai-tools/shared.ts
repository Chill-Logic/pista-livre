import type { Prisma } from "@prisma/client";
import { z } from "zod";
import type { AiToolContext, AiToolInfo } from "@/core/ai-tools/ai-tool.entity";
import { ValidationError } from "@/core/shared/errors";

type AiToolBase = Omit<AiToolInfo, "defaultOff" | "kind" | "area" | "alwaysOn" | "readOnly"> & {
  /** A read that saves a record (e.g. an export in the history): not read-only. */
  savesRecord?: boolean;
  /** Off until the admin turns it on (sensitive reads). Writes are off by default… */
  defaultOff?: boolean;
  /** …unless the owner decided a write is born ON (e.g. registrar_pedido_manutencao). */
  defaultOn?: boolean;
  /** Everyone has it and it can't be taken away (never a write). */
  alwaysOn?: boolean;
  /** The audit's `method` for this tool (default "tools/call"). */
  auditMethod?: string;
  /**
   * What the audit keeps of a result that carries a secret (an upload link
   * is a credential): the model still gets it in full, the log gets `***`.
   */
  auditRedact?(result: unknown): unknown;
};

/** Looks at data (read) or edits the open document (draft): runs right away. */
export interface AiRunTool extends AiToolBase {
  kind: "read" | "draft";
  run(input: unknown, ctx: AiToolContext): Promise<unknown>;
}

/** What a write tool would do, for the person to confirm (nothing saved yet). */
export interface AiWriteProposal {
  /** One sentence, in Portuguese: "Criar o lead João (11) 9…, origem Indicação". */
  summary: string;
  /** The fields as the person will see them: label → value ("Veículo desejado": "CG 160"). */
  details: Record<string, unknown>;
  /** What `execute` receives — already validated and resolved. */
  payload: unknown;
  /**
   * The same thing as the system's form fills it ("Preencher na tela"):
   * which form, its values (the form's own field names) and where each
   * value came from (to teach the person). Chat only; never stored.
   */
  form?: AiProposalForm;
}

export interface AiProposalForm {
  kind: "customer" | "rental" | "partnerContract";
  values: Record<string, unknown>;
  /** field → "da CNH anexada", "da ficha", "você disse no chat". */
  origins: Record<string, string>;
}

/**
 * Changes data, in TWO steps: `prepare` validates and describes (nothing is
 * saved); `execute` runs only after the person confirms the pending action
 * (chat: the Confirmar button; MCP: confirmar_acao with the token). Never
 * money.
 */
export interface AiWriteTool extends AiToolBase {
  kind: "write";
  prepare(input: unknown, ctx: AiToolContext): Promise<AiWriteProposal>;
  execute(payload: unknown, ctx: AiToolContext): Promise<unknown>;
  /**
   * The person saved it through the system's form instead ("Preencher na
   * tela"): finishes what the form doesn't do (e.g. the CNH and the files)
   * for the record it created. Absent = nothing left to do.
   */
  fulfill?(payload: unknown, recordId: string, ctx: AiToolContext): Promise<unknown>;
}

export type AiTool = AiRunTool | AiWriteTool;

/**
 * A read tool returns `{..., [TOOL_FILES_KEY]: documentIds}` to show stored
 * files to the model (it SEES them); the runner takes the key out of the JSON
 * and loads the bytes.
 */
export const TOOL_FILES_KEY = "__arquivos";

export const LIST_LIMIT = 20;
export const money = (d: Prisma.Decimal | number | null | undefined) =>
  d == null ? null : typeof d === "number" ? d : d.toNumber();
export const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
export const label = (map: Record<string, string>, code: string | null | undefined) =>
  code ? (map[code] ?? code) : null;

export function parse<S extends z.ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input ?? {});
  if (!result.success) {
    throw new ValidationError(
      `Entrada inválida: ${result.error.issues.map((i) => `${i.path.join(".") || "entrada"} ${i.message}`).join("; ")}`,
    );
  }
  return result.data;
}

export const vehicleLabel = (v: {
  plate: string;
  year: number;
  color: string | null;
  model: { name: string; brand: { name: string } };
}) => `${v.model.brand.name} ${v.model.name} ${v.year}${v.color ? ` ${v.color}` : ""} · ${v.plate}`;

export const VEHICLE_INCLUDE = { model: { include: { brand: true } } } as const;

export const byIdOrCode = z.object({ id: z.string().trim().min(1).max(60) });
export const searchText = z.object({ busca: z.string().trim().max(80).optional() });
/** `YYYY-MM-DD`, as the tools take dates. */
export const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use AAAA-MM-DD");
/** `YYYY-MM`, as the tools take months. */
export const isoMonth = z.string().regex(/^\d{4}-\d{2}$/, "use AAAA-MM");
