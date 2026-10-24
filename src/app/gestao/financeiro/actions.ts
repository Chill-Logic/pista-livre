"use server";

import { revalidatePath } from "next/cache";
import { container } from "@/infra/container";
import { ValidationError, isDomainError } from "@/core/shared/errors";
import { assertStaff } from "@/lib/staff-auth";
import { runAction, type ActionState } from "@/lib/action-result";
import type { PaymentMethod } from "@/core/ports/payment-gateway.port";
import type { PaymentPurpose } from "@/core/payments/payment.entity";
import type { PixKeyType } from "@/core/reimbursements/reimbursement.entity";
import type { TransferSourceAccount } from "@/core/transfers/transfer.entity";
import { buildChargeDescription } from "@/lib/charge-description";
import { paymentPurposeLabel } from "@/lib/labels";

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
    await assertStaff();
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
  const customText = String(formData.get("description") ?? "").trim();
  const parcelado = Boolean(String(formData.get("parcelado") ?? "").trim());
  const finePercent = percentOrUndef(formData.get("finePercent"));
  const interestPercent = percentOrUndef(formData.get("interestPercent"));

  const result = await runAction(async () => {
    await assertStaff();
    if (!customerId) throw new ValidationError("Selecione um cliente");

    // Descrição base: padrão da locação (finalidade != outro e há locação),
    // senão texto livre / genérico. `installmentLabel` acrescenta "— Parcela i/N".
    const rental =
      purpose !== "OTHER" && rentalId
        ? await container.rentals.getById(rentalId)
        : null;
    const describe = (installmentLabel?: string): string => {
      if (rental) {
        return buildChargeDescription({
          purpose,
          ratePeriod: rental.ratePeriod,
          vehicle: rental.vehicle,
          code: rental.code,
          installmentLabel,
        });
      }
      const base =
        customText || (purpose === "OTHER" ? "Cobrança avulsa" : paymentPurposeLabel(purpose));
      return installmentLabel ? `${base} — ${installmentLabel}` : base;
    };

    if (parcelado) {
      let items: { label: string; amount: number; dueDate: string }[];
      try {
        items = JSON.parse(String(formData.get("items") ?? "[]"));
      } catch {
        items = [];
      }
      if (!Array.isArray(items) || items.length === 0) {
        throw new ValidationError("Nenhuma parcela para emitir");
      }
      for (const item of items) {
        if (!(item.amount > 0) || !item.dueDate) {
          throw new ValidationError("Parcela inválida");
        }
      }
      for (const item of items) {
        await container.billing.createCharge({
          rentalId,
          customerId,
          method,
          amount: item.amount,
          dueDate: item.dueDate,
          purpose,
          label: item.label,
          description: describe(item.label),
          finePercent,
          interestPercent,
        });
      }
    } else {
      const amount = Number(formData.get("amount"));
      const dueDate = String(formData.get("dueDate") ?? "").trim();
      if (!(amount > 0)) throw new ValidationError("Informe um valor maior que zero");
      if (!dueDate) throw new ValidationError("Informe o vencimento");
      await container.billing.createCharge({
        rentalId,
        customerId,
        method,
        amount,
        dueDate,
        purpose,
        description: describe(),
        finePercent,
        interestPercent,
      });
    }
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

// ── Transferências (pix-out avulso) ───────────────────────────────────────────

export interface ValidateKeyState extends ActionState {
  owner?: {
    ownerName: string;
    bank: string | null;
    ownerDocument: string | null;
    /** Destination is one of the company's own accounts (Asaas sweep rule). */
    isCompanyAccount: boolean;
  };
}

/**
 * Pre-send DICT validation of the destination pix key (staff-only). Returns the
 * owner so the staff confirms WHO receives before moving money.
 */
export async function validateTransferKeyAction(
  _prev: ValidateKeyState,
  formData: FormData,
): Promise<ValidateKeyState> {
  const pixKey = String(formData.get("pixKey") ?? "").trim();
  const pixKeyType = String(formData.get("pixKeyType") ?? "") as PixKeyType;
  try {
    await assertStaff();
    const owner = await container.transfers.validatePixKey(pixKeyType, pixKey);
    return { ok: true, owner };
  } catch (error) {
    if (isDomainError(error)) return { error: error.message };
    throw error;
  }
}

/**
 * Emit a pix (staff-only). Branches by `mode`:
 * - avulso            → ad-hoc transfer (Transfer);
 * - reembolso_aberto  → approve an existing PENDING reimbursement;
 * - reembolso_novo    → create a customer-level reimbursement (rentalId null) and
 *                       approve it. All move real money — validate + guard.
 */
export async function createTransferAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const mode = String(formData.get("mode") || "avulso");

  const result = await runAction(async () => {
    const staff = await assertStaff();

    if (mode === "reembolso_aberto") {
      const reimbursementId = String(formData.get("reimbursementId") ?? "");
      if (!reimbursementId) {
        throw new ValidationError("Selecione um reembolso em aberto");
      }
      await container.reimbursements.approve(reimbursementId, staff.id);
      return;
    }

    if (mode === "reembolso_novo") {
      const customerId = String(formData.get("customerId") ?? "").trim();
      if (!customerId) throw new ValidationError("Selecione o cliente do reembolso");
      const amount = Number(formData.get("amount"));
      const pixKey = String(formData.get("pixKey") ?? "").trim();
      const pixKeyType = String(formData.get("pixKeyType") ?? "") as PixKeyType;
      const description = String(formData.get("description") ?? "").trim();
      // Confirm destination (DICT) and stamp the author into the reason.
      const owner = await container.transfers.validatePixKey(pixKeyType, pixKey);
      const reason = `${description || "Reembolso"} · por ${staff.name}`;
      const created = await container.reimbursements.request({
        customerId,
        rentalId: null,
        maintenanceId: null,
        walletMethodId: null,
        pixOwnerName: owner.ownerName,
        amount,
        reason,
        pixKey,
        pixKeyType,
      });
      await container.reimbursements.approve(created.id, staff.id);
      return;
    }

    // avulso
    const sourceAccount = String(
      formData.get("sourceAccount") || "INTER",
    ) as TransferSourceAccount;
    const amount = Number(formData.get("amount"));
    const pixKey = String(formData.get("pixKey") ?? "").trim();
    const pixKeyType = String(formData.get("pixKeyType") ?? "") as PixKeyType;
    const description = String(formData.get("description") ?? "").trim();
    const customerId = String(formData.get("customerId") ?? "").trim() || null;
    await container.transfers.emitAdhoc({
      sourceAccount,
      amount,
      pixKey,
      pixKeyType,
      description,
      customerId,
      userId: staff.id,
      userName: staff.name,
    });
  });

  if (result.ok) {
    revalidatePath("/gestao/financeiro");
    revalidatePath("/gestao/reembolsos");
  }
  return result;
}

/** Re-check a transfer's real status at the provider and settle it (staff-only). */
export async function syncTransferAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("id") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    await container.transfers.reconcile(id);
  });
  if (result.ok) revalidatePath("/gestao/financeiro");
  return result;
}

/** Revalida as telas onde uma cobrança aparece (as que o form informou). */
function revalidateChargeViews(rentalId: string | null, customerId: string | null) {
  revalidatePath("/gestao/financeiro");
  if (rentalId) revalidatePath(`/gestao/locacoes/${rentalId}`);
  if (customerId) revalidatePath(`/gestao/clientes/${customerId}`);
}

/**
 * Registrar um recebimento FORA do Asaas: o cliente pagou (ou vai pagar) direto
 * no nosso pix. Guarda quanto/quando deveria pagar e quanto/quando pagou — o
 * Asaas não é tocado, mas a cobrança conta nas métricas como qualquer outra.
 */
export interface ManualPaymentState extends ActionState {
  /** Id da cobrança criada — o diálogo usa para anexar os comprovantes. */
  paymentId?: string;
}

export async function recordManualPaymentAction(
  _prev: ManualPaymentState,
  formData: FormData,
): Promise<ManualPaymentState> {
  const customerId = String(formData.get("customerId") ?? "").trim();
  const rentalId = String(formData.get("rentalId") ?? "").trim() || null;
  const purpose = String(formData.get("purpose") || "RENT") as PaymentPurpose;
  const method = String(formData.get("method") || "PIX") as PaymentMethod;
  const amount = Number(formData.get("amount"));
  const dueDate = String(formData.get("dueDate") ?? "").trim();
  const settled = Boolean(String(formData.get("settled") ?? "").trim());
  const paidValue = Number(formData.get("paidValue"));
  const paidAt = String(formData.get("paidAt") ?? "").trim() || null;
  const note = String(formData.get("label") ?? "").trim() || null;

  let paymentId: string | undefined;
  const result = await runAction(async () => {
    await assertStaff();
    if (!customerId) throw new ValidationError("Selecione um cliente");
    if (!(amount > 0)) {
      throw new ValidationError("Informe quanto o cliente deveria pagar");
    }
    if (!dueDate) {
      throw new ValidationError("Informe quando o cliente deveria pagar");
    }
    if (settled && !(paidValue > 0)) {
      throw new ValidationError("Informe o valor recebido");
    }
    if (settled && !paidAt) {
      throw new ValidationError("Informe a data do recebimento");
    }

    const payment = await container.billing.createCharge({
      channel: "manual",
      rentalId,
      customerId,
      method,
      amount,
      dueDate,
      purpose,
      label: note ?? undefined,
      description: note ?? paymentPurposeLabel(purpose),
      paidValue: settled ? paidValue : null,
      paidAt: settled ? paidAt : null,
    });
    paymentId = payment.id;
  });

  if (result.ok) revalidateChargeViews(rentalId, customerId);
  return { ...result, paymentId };
}

/**
 * Dar baixa numa cobrança em aberto paga por fora. Se ela existe no Asaas, é
 * marcada lá como "recebida em dinheiro" (com valor e data), para o cliente
 * parar de ser cobrado e os dois lados concordarem.
 */
export async function settleChargeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const paymentId = String(formData.get("paymentId") ?? "").trim();
  const rentalId = String(formData.get("rentalId") ?? "").trim() || null;
  const customerId = String(formData.get("customerId") ?? "").trim() || null;
  const paidValue = Number(formData.get("paidValue"));
  const paidAt = String(formData.get("paidAt") ?? "").trim();
  const notifyCustomer = Boolean(String(formData.get("notifyCustomer") ?? "").trim());

  const result = await runAction(async () => {
    await assertStaff();
    if (!paymentId) throw new ValidationError("Cobrança não informada");
    await container.billing.settleCharge(paymentId, {
      paidValue,
      paidAt,
      notifyCustomer,
    });
  });

  if (result.ok) revalidateChargeViews(rentalId, customerId);
  return result;
}

/**
 * Corrigir a baixa de uma cobrança manual já paga (data/valor lançados
 * errado). Local: a cobrança não existe no Asaas.
 */
export async function correctSettlementAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const paymentId = String(formData.get("paymentId") ?? "").trim();
  const rentalId = String(formData.get("rentalId") ?? "").trim() || null;
  const customerId = String(formData.get("customerId") ?? "").trim() || null;
  const paidValue = Number(formData.get("paidValue"));
  const paidAt = String(formData.get("paidAt") ?? "").trim();

  const result = await runAction(async () => {
    await assertStaff();
    if (!paymentId) throw new ValidationError("Cobrança não informada");
    await container.billing.correctSettlement(paymentId, { paidValue, paidAt });
  });

  if (result.ok) revalidateChargeViews(rentalId, customerId);
  return result;
}
