"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { container } from "@/infra/container";
import { UnauthorizedError, ValidationError } from "@/core/shared/errors";
import { runAction, type ActionState } from "@/lib/action-result";
import type { PaymentMethod } from "@/core/ports/payment-gateway.port";
import type { PaymentPurpose } from "@/core/payments/payment.entity";
import { buildChargeDescription } from "@/lib/charge-description";
import { paymentPurposeLabel } from "@/lib/labels";

async function assertStaff() {
  const session = await auth();
  if (!session?.user || session.user.kind === "customer") {
    throw new UnauthorizedError("Apenas staff");
  }
}

function percentOrUndef(v: FormDataEntryValue | null): number | undefined {
  const s = String(v ?? "").trim();
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export interface SyncState extends ActionState {
  summary?: string;
}

/**
 * Reconcile local charges with the Asaas panel (backfill): imports charges we
 * don't have and refreshes status/settlement of the ones we do — so the metrics
 * reflect reality even for charges created outside the system or missed webhooks.
 */
export async function syncChargesAction(): Promise<SyncState> {
  let summary: string | undefined;
  const result = await runAction(async () => {
    const session = await auth();
    if (!session?.user || session.user.kind === "customer") {
      throw new UnauthorizedError("Apenas staff");
    }
    const r = await container.billing.backfillCharges();
    summary = `Importadas ${r.imported} · atualizadas ${r.updated} · ignoradas ${r.skipped}`;
  });

  if (result.ok) revalidatePath("/gestao/financeiro");
  return { ...result, summary };
}

/**
 * Emit a charge straight from the Financeiro screen — customer required (Asaas
 * needs one), rental optional. Purpose caução/aluguel build the standard
 * description when a rental is linked; "outro" uses a generic/free text.
 */
export async function createStandaloneChargeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const customerId = String(formData.get("customerId") ?? "");
  const rentalId = String(formData.get("rentalId") ?? "").trim() || null;
  const purpose = String(formData.get("purpose") || "OTHER") as PaymentPurpose;
  const method = String(formData.get("method") || "PIX") as PaymentMethod;
  const amount = Number(formData.get("amount"));
  const dueDate = String(formData.get("dueDate") ?? "").trim();
  const customText = String(formData.get("description") ?? "").trim();

  const result = await runAction(async () => {
    await assertStaff();
    if (!customerId) throw new ValidationError("Selecione um cliente");
    if (!(amount > 0)) throw new ValidationError("Informe um valor maior que zero");
    if (!dueDate) throw new ValidationError("Informe o vencimento");

    let description: string;
    if (purpose !== "OTHER" && rentalId) {
      const rental = await container.rentals.getById(rentalId);
      description = buildChargeDescription({
        purpose,
        ratePeriod: rental.ratePeriod,
        vehicle: rental.vehicle,
        code: rental.code,
      });
    } else if (customText) {
      description = customText;
    } else {
      description =
        purpose === "OTHER" ? "Cobrança avulsa" : paymentPurposeLabel(purpose);
    }

    await container.billing.createCharge({
      rentalId,
      customerId,
      method,
      amount,
      dueDate,
      purpose,
      description,
      finePercent: percentOrUndef(formData.get("finePercent")),
      interestPercent: percentOrUndef(formData.get("interestPercent")),
    });
  });

  if (result.ok) revalidatePath("/gestao/financeiro");
  return result;
}

/**
 * Emit a fiscal invoice (NFS-e) straight from the Financeiro screen — customer
 * required, rental optional (sets externalReference to tie it to the rental).
 */
export async function issueStandaloneInvoiceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const customerId = String(formData.get("customerId") ?? "");
  const rentalId = String(formData.get("rentalId") ?? "").trim() || null;
  const value = Number(formData.get("value"));
  const description = String(formData.get("description") ?? "").trim();

  const result = await runAction(async () => {
    await assertStaff();
    if (!customerId) throw new ValidationError("Selecione um cliente");
    if (!(value > 0)) throw new ValidationError("Informe um valor maior que zero");
    if (!description) throw new ValidationError("Informe a descrição do serviço");

    await container.billing.issueInvoice({
      customerId,
      rentalId,
      serviceDescription: description,
      value,
      effectiveDate: new Date().toISOString().slice(0, 10),
    });
  });

  if (result.ok) revalidatePath("/gestao/financeiro");
  return result;
}
