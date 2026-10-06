"use server";

import { revalidatePath } from "next/cache";
import { container } from "@/infra/container";
import { assertStaff } from "@/lib/staff-auth";
import { runAction, type ActionState } from "@/lib/action-result";
import type {
  DebtInterestPeriod,
  DebtLenderType,
} from "@/core/debts/debt.entity";

/**
 * Débitos da empresa (empréstimos TOMADOS). Movem dinheiro nosso só no papel —
 * nenhum gateway é tocado —, mas são staff-only como todo o Financeiro:
 * `assertStaff()` é a primeira linha dentro do `runAction` (o middleware guarda
 * a rota, não a action).
 */

function optional(formData: FormData, key: string): string | null {
  const value = String(formData.get(key) ?? "").trim();
  return value.length ? value : null;
}

/** Uma data de calendário do form (YYYY-MM-DD) vira meia-noite UTC. */
function calendarDate(formData: FormData, key: string): Date | null {
  const value = optional(formData, key);
  return value ? new Date(value) : null;
}

/** Os campos do empréstimo, lidos do form (o credor o serviço resolve). */
function debtInput(formData: FormData) {
  const interest = optional(formData, "interestPercent");
  return {
    lenderType: String(formData.get("lenderType") || "OTHER") as DebtLenderType,
    lenderCustomerId: optional(formData, "lenderCustomerId"),
    lenderSupplierId: optional(formData, "lenderSupplierId"),
    lenderUserId: optional(formData, "lenderUserId"),
    lenderName: optional(formData, "lenderName"),
    principal: Number(formData.get("principal")),
    interestPercent: interest == null ? null : Number(interest),
    interestPeriod: String(
      formData.get("interestPeriod") || "TOTAL",
    ) as DebtInterestPeriod,
    // `new Date(null)` seria 1970 — a validação do schema precisa ver o vazio.
    borrowedAt: calendarDate(formData, "borrowedAt") ?? new Date(NaN),
    dueDate: calendarDate(formData, "dueDate"),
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
  if (result.ok) revalidatePath("/gestao/financeiro");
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
  if (result.ok) revalidatePath("/gestao/financeiro");
  return result;
}

export async function deleteDebtAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("id") ?? "");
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
  if (result.ok) revalidatePath("/gestao/financeiro");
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
        paidAt: calendarDate(formData, "paidAt") ?? new Date(NaN),
        notes: optional(formData, "notes"),
      },
      staff.id,
    );
    debtPaymentId = payment.id;
  });
  if (result.ok) revalidatePath("/gestao/financeiro");
  return { ...result, debtPaymentId };
}

/** Desfaz um pagamento lançado errado — a dívida volta a dever o valor. */
export async function deleteDebtPaymentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("paymentId") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    // Comprovantes saem junto (banco + bucket) — sem arquivo órfão.
    await container.documents.deleteByOwner("DEBT_PAYMENT", id);
    await container.debts.deletePayment(id);
  });
  if (result.ok) revalidatePath("/gestao/financeiro");
  return result;
}
