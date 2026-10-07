"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { assertStaff } from "@/lib/staff-auth";
import { runAction, type ActionState } from "@/lib/action-result";
import { safeInternalPath } from "@/lib/safe-redirect";
import { ValidationError } from "@/core/shared/errors";
import type {
  DebtInterestBase,
  DebtInterestMode,
  DebtInterestPeriod,
  DebtKind,
} from "@/core/debts/debt.entity";
import type { DebtLenderInput } from "@/core/debts/debt.dto";

/**
 * Débitos da empresa (empréstimos TOMADOS). Movem dinheiro nosso só no papel —
 * nenhum gateway é tocado —, mas são staff-only como todo o Financeiro:
 * `assertStaff()` é a primeira linha dentro do `runAction` (o middleware guarda
 * a rota, não a action).
 */

/** Revalida o Financeiro e, quando se sabe qual, a tela da dívida. */
function revalidateDebtViews(debtId?: string | null): void {
  revalidatePath("/gestao/financeiro");
  if (debtId) revalidatePath(`/gestao/financeiro/debitos/${debtId}`);
}

function optional(formData: FormData, key: string): string | null {
  const value = String(formData.get(key) ?? "").trim();
  return value.length ? value : null;
}

/** Uma data de calendário do form (YYYY-MM-DD) vira meia-noite UTC. */
function calendarDate(formData: FormData, key: string): Date | null {
  const value = optional(formData, key);
  return value ? new Date(value) : null;
}

/**
 * Os credores vêm como JSON (lista dinâmica no formulário). Só o formato é
 * conferido aqui — QUEM é cada um, e o nome que vale, o serviço resolve pelo
 * cadastro.
 */
function lendersInput(formData: FormData): DebtLenderInput[] {
  const raw = String(formData.get("lenders") ?? "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw || "[]");
  } catch {
    throw new ValidationError("Lista de credores inválida");
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new ValidationError("Informe ao menos um credor");
  }
  return parsed as DebtLenderInput[];
}

/** Os campos do empréstimo, lidos do form (os credores o serviço resolve). */
function debtInput(formData: FormData) {
  const interest = optional(formData, "interestPercent");
  return {
    lenders: lendersInput(formData),
    kind: String(formData.get("kind") || "LOAN") as DebtKind,
    vehicleId: optional(formData, "vehicleId"),
    // Checkbox: só chega quando marcado.
    countsAsCost: formData.get("countsAsCost") != null,
    principal: Number(formData.get("principal")),
    interestPercent: interest == null ? null : Number(interest),
    interestPeriod: String(
      formData.get("interestPeriod") || "TOTAL",
    ) as DebtInterestPeriod,
    interestMode: String(
      formData.get("interestMode") || "SIMPLE",
    ) as DebtInterestMode,
    interestBase: String(
      formData.get("interestBase") || "PRINCIPAL",
    ) as DebtInterestBase,
    // `new Date(null)` seria 1970 — a validação do schema precisa ver o vazio.
    borrowedAt: calendarDate(formData, "borrowedAt") ?? new Date(NaN),
    dueDate: calendarDate(formData, "dueDate"),
    installments: Number(formData.get("installments") || 1),
    notes: optional(formData, "notes"),
  };
}

export interface DebtFormState extends ActionState {
  /** Id da dívida criada — o diálogo usa para subir os anexos. */
  debtId?: string;
}

export async function createDebtAction(
  _prev: DebtFormState,
  formData: FormData,
): Promise<DebtFormState> {
  let debtId: string | undefined;
  const result = await runAction(async () => {
    const staff = await assertStaff();
    const debt = await container.debts.create(debtInput(formData), staff.id);
    debtId = debt.id;
  });
  if (result.ok) revalidateDebtViews(debtId);
  return { ...result, debtId };
}

export async function updateDebtAction(
  _prev: DebtFormState,
  formData: FormData,
): Promise<DebtFormState> {
  const id = String(formData.get("id") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    await container.debts.update(id, debtInput(formData));
  });
  if (result.ok) revalidateDebtViews(id);
  return result;
}

export async function deleteDebtAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("id") ?? "");
  // Excluir a partir da tela de detalhe tem que sair dela (a página some).
  const returnTo = formData.get("returnTo")
    ? safeInternalPath(formData.get("returnTo"), "/gestao/financeiro")
    : null;
  const result = await runAction(async () => {
    await assertStaff();
    // A dívida leva os pagamentos (cascade no banco), então os anexos — dela e
    // deles — precisam sair aqui, senão ficariam órfãos no bucket.
    const debt = await container.debts.getById(id);
    for (const payment of debt.payments) {
      await container.documents.deleteByOwner("DEBT_PAYMENT", payment.id);
    }
    await container.documents.deleteByOwner("DEBT", id);
    await container.debts.delete(id);
  });
  if (!result.ok) return result;
  revalidatePath("/gestao/financeiro");
  if (returnTo) redirect(returnTo);
  return result;
}

export interface DebtPaymentState extends ActionState {
  /** Id do pagamento criado — o diálogo usa para subir os comprovantes. */
  debtPaymentId?: string;
}

/** Um pedaço pago ao credor (são N por dívida, até quitar). */
export async function addDebtPaymentAction(
  _prev: DebtPaymentState,
  formData: FormData,
): Promise<DebtPaymentState> {
  let debtPaymentId: string | undefined;
  const result = await runAction(async () => {
    const staff = await assertStaff();
    const payment = await container.debts.addPayment(
      {
        debtId: String(formData.get("debtId") ?? ""),
        amount: Number(formData.get("amount")),
        surcharge: Number(formData.get("surcharge") || 0),
        discount: Number(formData.get("discount") || 0),
        barcode: optional(formData, "barcode"),
        paidAt: calendarDate(formData, "paidAt") ?? new Date(NaN),
        notes: optional(formData, "notes"),
      },
      staff.id,
    );
    debtPaymentId = payment.id;
  });
  if (result.ok) revalidateDebtViews(String(formData.get("debtId") ?? ""));
  return { ...result, debtPaymentId };
}

/** Desfaz um pagamento lançado errado — a dívida volta a dever o valor. */
export async function deleteDebtPaymentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("paymentId") ?? "");
  let debtId: string | null = null;
  const result = await runAction(async () => {
    await assertStaff();
    // Comprovantes saem junto (banco + bucket) — sem arquivo órfão.
    await container.documents.deleteByOwner("DEBT_PAYMENT", id);
    debtId = (await container.debts.deletePayment(id)).debtId;
  });
  if (result.ok) revalidateDebtViews(debtId);
  return result;
}
