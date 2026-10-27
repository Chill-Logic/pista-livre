"use server";

import { revalidatePath } from "next/cache";
import { container } from "@/infra/container";
import { runAction, type ActionState } from "@/lib/action-result";
import { assertStaff } from "@/lib/staff-auth";
import type { CustomerDebtInput } from "@/core/customer-debts/customer-debt.service";

/** Ficha do cliente + locações (a conciliação mostra a parte do débito). */
function revalidateCustomer(customerId: string): void {
  revalidatePath(`/gestao/clientes/${customerId}`);
  revalidatePath("/gestao/locacoes", "layout");
}

function debtInput(formData: FormData): CustomerDebtInput {
  return {
    origin: String(formData.get("origin") ?? ""),
    description: String(formData.get("description") ?? ""),
    amount: Number(formData.get("amount")),
    incurredAt: String(formData.get("incurredAt") ?? "").trim(),
    startsAt: String(formData.get("startsAt") ?? "").trim(),
    notes: String(formData.get("notes") ?? ""),
  };
}

export type CustomerDebtState = ActionState & { debtId?: string };

// Cria ou edita (com `debtId`) um débito do cliente. Devolve o id para o
// diálogo subir os anexos (um arquivo por request).
export async function saveCustomerDebtAction(
  _prev: CustomerDebtState,
  formData: FormData,
): Promise<CustomerDebtState> {
  const customerId = String(formData.get("customerId") ?? "");
  const debtId = String(formData.get("debtId") ?? "");
  let savedId: string | undefined;

  const result = await runAction(async () => {
    const staff = await assertStaff();
    const debt = debtId
      ? await container.customerDebts.update(debtId, debtInput(formData))
      : await container.customerDebts.create(
          customerId,
          debtInput(formData),
          staff.id,
        );
    savedId = debt.id;
  });

  if (result.ok) revalidateCustomer(customerId);
  return { ...result, debtId: savedId };
}

// Exclui o débito (e os anexos dele — banco + bucket, sem órfão).
export async function deleteCustomerDebtAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const customerId = String(formData.get("customerId") ?? "");
  const debtId = String(formData.get("debtId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.documents.deleteByOwner("CUSTOMER_DEBT", debtId);
    await container.customerDebts.delete(debtId);
  });

  if (result.ok) revalidateCustomer(customerId);
  return result;
}

// Pagamento direto (à vista, fora da diária).
export async function addCustomerDebtPaymentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const customerId = String(formData.get("customerId") ?? "");

  const result = await runAction(async () => {
    const staff = await assertStaff();
    await container.customerDebts.addPayment(
      String(formData.get("debtId") ?? ""),
      {
        amount: Number(formData.get("amount")),
        paidAt: String(formData.get("paidAt") ?? "").trim(),
        notes: String(formData.get("notes") ?? ""),
      },
      staff.id,
    );
  });

  if (result.ok) revalidateCustomer(customerId);
  return result;
}

export async function deleteCustomerDebtPaymentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const customerId = String(formData.get("customerId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.customerDebts.removePayment(
      String(formData.get("paymentId") ?? ""),
    );
  });

  if (result.ok) revalidateCustomer(customerId);
  return result;
}
