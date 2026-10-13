"use server";

import { revalidatePath } from "next/cache";
import { container } from "@/infra/container";
import { ValidationError } from "@/core/shared/errors";
import { assertStaff } from "@/lib/staff-auth";
import { runAction, type ActionState } from "@/lib/action-result";
import { statementSourceLabel } from "@/lib/labels";
import {
  STATEMENT_SOURCES,
  type StatementSourceKind,
} from "@/core/statements/statement.entity";

const EXTRATO_PATH = "/gestao/financeiro/extrato";

function parseSource(value: FormDataEntryValue | null): StatementSourceKind {
  const source = String(value ?? "").toUpperCase();
  if (!STATEMENT_SOURCES.includes(source as StatementSourceKind)) {
    throw new ValidationError("Origem inválida");
  }
  return source as StatementSourceKind;
}

function numberOrNull(value: FormDataEntryValue | null): number | null {
  const n = Number(String(value ?? "").trim());
  return Number.isFinite(n) ? n : null;
}

/**
 * Grava a NOSSA descrição de um lançamento. O extrato é read-through, então o
 * que fica guardado é só este texto, casado pela chave da transação — apagar o
 * texto apaga a nota (não guardamos descrição em branco).
 */
export async function saveStatementNoteAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const result = await runAction(async () => {
    const staff = await assertStaff();
    await container.statements.saveNote({
      source: parseSource(formData.get("source")),
      transactionKey: String(formData.get("transactionKey") ?? ""),
      note: String(formData.get("note") ?? ""),
      transactionDate: String(formData.get("date") ?? "").trim() || null,
      amount: numberOrNull(formData.get("amount")),
      originalDescription:
        String(formData.get("originalDescription") ?? "").trim() || null,
      userId: staff.id,
    });
  });

  if (result.ok) revalidatePath(EXTRATO_PATH);
  return result;
}

/**
 * Marca/desmarca o lançamento como transferência entre as NOSSAS contas. A
 * linha continua no extrato (é a prova do banco), mas sai do faturamento e do
 * gasto do período — um pix Asaas→Inter é o mesmo dinheiro aparecendo nos dois
 * extratos, e somá-lo duas vezes inflaria os dois lados.
 */
export async function setStatementInternalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const result = await runAction(async () => {
    const staff = await assertStaff();
    await container.statements.setInternal({
      source: parseSource(formData.get("source")),
      transactionKey: String(formData.get("transactionKey") ?? ""),
      internal: formData.get("internal") === "1",
      transactionDate: String(formData.get("date") ?? "").trim() || null,
      amount: numberOrNull(formData.get("amount")),
      originalDescription:
        String(formData.get("originalDescription") ?? "").trim() || null,
      userId: staff.id,
    });
  });

  if (result.ok) revalidatePath(EXTRATO_PATH);
  return result;
}

export interface ExportStatementState extends ActionState {
  /** Arquivos gerados nesta exportação (o cliente dispara o download deles). */
  files?: { id: string; fileName: string }[];
  /** Origens que não saíram (banco fora do ar) — as outras saíram mesmo assim. */
  warning?: string;
}

/**
 * Etapa 2: gera a planilha de cada origem marcada, guarda no bucket e registra
 * a exportação. Devolve os arquivos para o navegador baixar — o conteúdo nunca
 * passa pela server action (é a rota de download que serve os bytes).
 */
export async function exportStatementAction(
  _prev: ExportStatementState,
  formData: FormData,
): Promise<ExportStatementState> {
  let files: { id: string; fileName: string }[] = [];
  let warning: string | undefined;

  const result = await runAction(async () => {
    const staff = await assertStaff();
    const sources = formData
      .getAll("sources")
      .map((v) => parseSource(v))
      .filter((s, i, all) => all.indexOf(s) === i);

    const { exports, failures } = await container.statements.export({
      sources,
      period: {
        start: String(formData.get("inicio") ?? "").trim(),
        end: String(formData.get("fim") ?? "").trim(),
      },
      userId: staff.id,
      userName: staff.name,
    });
    files = exports.map((e) => ({ id: e.id, fileName: e.fileName }));
    // Uma origem fora do ar não anula a outra: avisa qual faltou.
    warning = failures.length
      ? failures
          .map((f) => `${statementSourceLabel(f.source)}: ${f.message}`)
          .join(" · ")
      : undefined;
  });

  if (result.ok) revalidatePath(EXTRATO_PATH);
  return { ...result, files, warning };
}

/** Apaga uma exportação do histórico — registro e arquivo, sem deixar órfão. */
export async function deleteStatementExportAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const result = await runAction(async () => {
    await assertStaff();
    const id = String(formData.get("id") ?? "").trim();
    if (!id) throw new ValidationError("Exportação não informada");
    await container.statements.deleteExport(id);
  });

  if (result.ok) revalidatePath(EXTRATO_PATH);
  return result;
}
