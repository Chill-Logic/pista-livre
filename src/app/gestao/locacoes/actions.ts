"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { runAction, type ActionState } from "@/lib/action-result";
import { assertStaff } from "@/lib/staff-auth";
import { ValidationError } from "@/core/shared/errors";
import type {
  ChargeChannel,
  PaymentPurpose,
} from "@/core/payments/payment.entity";
import { planCautionCharges } from "@/core/rentals/caution-plan";
import { rateOn } from "@/core/rentals/rate-segments";
import { billRental } from "@/infra/jobs/rent-billing.job";
import { paymentPurposeLabel, weekdayLabel } from "@/lib/labels";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { buildChargeDescription } from "@/lib/charge-description";
import type {
  CreateRentalInput,
  UpdateRentalInput,
} from "@/core/rentals/rental.dto";
import {
  RENTALS_PAGE_SIZE,
  type CautionInstallment,
  type CautionType,
  type PaymentMethod,
  type Rental,
  type RentalSource,
  type RentalStatus,
  type RentBillingTiming,
} from "@/core/rentals/rental.entity";
import type { RatePeriod } from "@/core/vehicles/vehicle.entity";

/** Fetches a page of rentals for the infinite-scroll list. */
export async function fetchRentalsPage(input: {
  page: number;
  status?: string;
  search?: string;
}): Promise<{ items: Rental[]; hasMore: boolean }> {
  const page = await container.rentals.list({
    status: (input.status || undefined) as never,
    search: input.search || undefined,
    page: input.page,
    pageSize: RENTALS_PAGE_SIZE,
  });
  return { items: page.items, hasMore: page.page < page.totalPages };
}

// Optional selects submit the sentinel "none" for "not set".
function isBlank(s: string): boolean {
  return s === "" || s === "none";
}
function dateOrNull(v: FormDataEntryValue | null): Date | null {
  const s = String(v ?? "").trim();
  return s ? new Date(s) : null;
}
function numOrNull(v: FormDataEntryValue | null): number | null {
  const s = String(v ?? "").trim();
  return isBlank(s) ? null : Number(s);
}
function strOrNull(v: FormDataEntryValue | null): string | null {
  const s = String(v ?? "").trim();
  return isBlank(s) ? null : s;
}
function installmentsOrNull(
  v: FormDataEntryValue | null,
): CautionInstallment[] | null {
  const s = String(v ?? "").trim();
  if (!s || s === "[]") return null;
  try {
    const arr = JSON.parse(s);
    return Array.isArray(arr) && arr.length
      ? (arr as CautionInstallment[])
      : null;
  } catch {
    return null;
  }
}

function readBase(formData: FormData): UpdateRentalInput {
  return {
    customerId: String(formData.get("customerId") ?? ""),
    vehicleId: String(formData.get("vehicleId") ?? ""),
    startDate: new Date(String(formData.get("startDate") ?? "")),
    endDate: dateOrNull(formData.get("endDate")),
    rate: Number(formData.get("rate")),
    ratePeriod: (String(formData.get("ratePeriod") || "WEEKLY") as RatePeriod),
    paymentMethod: strOrNull(formData.get("paymentMethod")) as
      | PaymentMethod
      | null,
    paymentWeekday: numOrNull(formData.get("paymentWeekday")),
    cautionType: strOrNull(formData.get("cautionType")) as CautionType | null,
    cautionTotal: numOrNull(formData.get("cautionTotal")),
    cautionInstallmentValue: numOrNull(formData.get("cautionInstallmentValue")),
    cautionWeekday: numOrNull(formData.get("cautionWeekday")),
    cautionInstallments: installmentsOrNull(
      formData.get("cautionInstallments"),
    ),
    rentBillingTiming: String(
      formData.get("rentBillingTiming") || "CYCLE_END",
    ) as RentBillingTiming,
    notes: strOrNull(formData.get("notes")),
  };
}

export async function createRentalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let rentalId: string | null = null;

  const input: CreateRentalInput = {
    ...readBase(formData),
    status: (String(formData.get("status") || "DRAFT") as RentalStatus),
    source: (formData.get("retroactive")
      ? "MANUAL"
      : "SYSTEM") as RentalSource,
  };

  const result = await runAction(async () => {
    await assertStaff();
    const rental = await container.rentals.create(input);
    rentalId = rental.id;
  });

  if (!result.ok) return result;

  revalidatePath("/gestao/locacoes");
  redirect(`/gestao/locacoes/${rentalId}`);
}

export async function updateRentalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("rentalId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.rentals.update(id, readBase(formData));
  });

  if (!result.ok) return result;

  revalidatePath("/gestao/locacoes");
  revalidatePath(`/gestao/locacoes/${id}`);
  redirect(`/gestao/locacoes/${id}`);
}

export async function changeRentalStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("rentalId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.rentals.changeStatus(id, {
      status: formData.get("status") as never,
    });
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${id}`);
  return result;
}

// Single charge (aluguel/multa/outro). The description follows the standard
// pattern (built here, presentation layer) and isn't user-editable — except for
// "outro", which takes a free-text description.
export async function createChargeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const amount = Number(formData.get("amount"));
  const dueDate = String(formData.get("dueDate") ?? "").trim();
  const purpose = String(formData.get("purpose") || "OTHER") as PaymentPurpose;
  // Aluguel: a vigência que paga, quando difere do vencimento (a diária do
  // feriado regerada para vencer no dia seguinte).
  const referenceDate =
    purpose === "RENT" ? String(formData.get("referenceDate") ?? "").trim() || null : null;
  let confirm: string | undefined;

  const result = await runAction(async () => {
    await assertStaff();
    if (!(amount > 0)) {
      throw new ValidationError("Informe um valor maior que zero");
    }
    if (!dueDate) throw new ValidationError("Informe o vencimento");

    // A emissão avulsa não tinha trava de duplicata (o robô tem): duas
    // cobranças de aluguel para o mesmo dia saem quando alguém regera uma
    // diária sem dizer de que dia ela é. Avisa — não bloqueia, há casos
    // legítimos — e quem emite confirma ou informa o "Referente a".
    if (purpose === "RENT" && formData.get("confirmDuplicate") !== "1") {
      const day = referenceDate ?? dueDate;
      if (await container.billing.hasRentChargeOn(rentalId, new Date(`${day}T00:00:00Z`))) {
        const [y, m, d] = day.split("-");
        confirm = `Já existe cobrança de aluguel para ${d}/${m}/${y}. Se esta é de outro dia, informe em "Referente a".`;
        return;
      }
    }

    const rental = await container.rentals.getById(rentalId); // 404 if missing
    const description =
      purpose === "OTHER"
        ? (strOrNull(formData.get("description")) ??
          paymentPurposeLabel("OTHER"))
        : buildChargeDescription({
            purpose,
            ratePeriod: rental.ratePeriod,
            vehicle: rental.vehicle,
            code: rental.code,
          });

    await container.billing.createCharge({
      rentalId,
      customerId: rental.customer.id,
      method: String(formData.get("method") || "PIX") as PaymentMethod,
      amount,
      dueDate,
      purpose,
      description,
      referenceDate,
      finePercent: percentOrUndef(formData.get("finePercent")),
      interestPercent: percentOrUndef(formData.get("interestPercent")),
    });
  });

  if (confirm) return { confirm };
  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

/** Corrige a vigência ("Referente a") de uma cobrança de aluguel — só local. */
export async function setChargeReferenceDateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const paymentId = String(formData.get("paymentId") ?? "");
  const rentalId = String(formData.get("rentalId") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    await container.billing.setChargeReferenceDate(
      paymentId,
      String(formData.get("referenceDate") ?? "").trim() || null,
    );
  });
  if (result.ok && rentalId) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

/** Parse a percent field: a finite >= 0 number, else undefined (use default). */
function percentOrUndef(v: FormDataEntryValue | null): number | undefined {
  const s = String(v ?? "").trim();
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

// Caução: emits one charge per installment derived from the contract config.
export async function createCautionChargesAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const method = String(formData.get("method") || "PIX") as PaymentMethod;
  const finePercent = percentOrUndef(formData.get("finePercent"));
  const interestPercent = percentOrUndef(formData.get("interestPercent"));

  const result = await runAction(async () => {
    await assertStaff();
    const rental = await container.rentals.getById(rentalId); // 404 if missing

    // Items come from the dialog (due dates may have been edited); fall back to
    // the contract plan if absent.
    let items: { label: string; amount: number; dueDate: string }[];
    try {
      items = JSON.parse(String(formData.get("items") ?? "[]"));
    } catch {
      items = [];
    }
    if (!Array.isArray(items) || items.length === 0) {
      items = planCautionCharges(rental);
    }
    if (items.length === 0) {
      throw new ValidationError("Esta locação não tem caução configurada");
    }
    for (const item of items) {
      if (!(item.amount > 0) || !item.dueDate) {
        throw new ValidationError("Parcela de caução inválida");
      }
    }

    let created = 0;
    for (const item of items) {
      // Dedup: skip a caução parcel already emitted for that due date.
      const exists = await container.billing.hasChargeOn(
        rentalId,
        "CAUTION",
        new Date(item.dueDate),
      );
      if (exists) continue;

      const description = buildChargeDescription({
        purpose: "CAUTION",
        vehicle: rental.vehicle,
        code: rental.code,
        installmentLabel: items.length > 1 ? item.label : null,
      });
      await container.billing.createCharge({
        rentalId,
        customerId: rental.customer.id,
        method,
        amount: item.amount,
        dueDate: item.dueDate,
        purpose: "CAUTION",
        label: items.length > 1 ? item.label : undefined,
        description,
        finePercent,
        interestPercent,
      });
      created++;
    }

    if (created === 0) {
      throw new ValidationError(
        "As cobranças de caução desta locação já foram emitidas",
      );
    }
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

// Parcelamento genérico: emite N cobranças (uma por parcela) para qualquer
// finalidade não-caução. As parcelas vêm do diálogo (label/valor/vencimento,
// datas editáveis) — NÃO usamos o parcelamento nativo do Asaas (mensal fixo);
// ver src/core/payments/installment-plan.ts.
export async function createInstallmentChargesAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const purpose = String(formData.get("purpose") || "OTHER") as PaymentPurpose;
  const method = String(formData.get("method") || "PIX") as PaymentMethod;
  const finePercent = percentOrUndef(formData.get("finePercent"));
  const interestPercent = percentOrUndef(formData.get("interestPercent"));
  const otherText = strOrNull(formData.get("description"));

  const result = await runAction(async () => {
    await assertStaff();
    const rental = await container.rentals.getById(rentalId); // 404 if missing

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

    let created = 0;
    for (const item of items) {
      // Dedup por (finalidade, vencimento): protege contra duplo submit; parcelas
      // de uma mesma série nunca compartilham vencimento.
      const exists = await container.billing.hasChargeOn(
        rentalId,
        purpose,
        new Date(item.dueDate),
      );
      if (exists) continue;

      const description =
        purpose === "OTHER"
          ? `${otherText ?? paymentPurposeLabel("OTHER")} — ${item.label}`
          : buildChargeDescription({
              purpose,
              ratePeriod: rental.ratePeriod,
              vehicle: rental.vehicle,
              code: rental.code,
              installmentLabel: item.label,
            });

      await container.billing.createCharge({
        rentalId,
        customerId: rental.customer.id,
        method,
        amount: item.amount,
        dueDate: item.dueDate,
        purpose,
        label: item.label,
        description,
        finePercent,
        interestPercent,
      });
      created++;
    }

    if (created === 0) {
      throw new ValidationError("Essas parcelas já foram emitidas");
    }
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

// Edit a charge (value/vencimento) on both sides. Only non-paid charges.
export async function updateChargeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const amount = Number(formData.get("amount"));
  const dueDate = String(formData.get("dueDate") ?? "").trim();

  const result = await runAction(async () => {
    await assertStaff();
    if (!(amount > 0)) {
      throw new ValidationError("Informe um valor maior que zero");
    }
    if (!dueDate) throw new ValidationError("Informe o vencimento");
    await container.billing.updateCharge(
      String(formData.get("paymentId") ?? ""),
      { amount, dueDate },
    );
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

// Issue a fiscal invoice (NFS-e) for the rental's customer. Value/description
// come reviewed from the dialog (aluguel = the month's rent, caução = caução).
export async function issueInvoiceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const value = Number(formData.get("value"));
  const effectiveDate = String(formData.get("effectiveDate") ?? "").trim();
  const serviceDescription = String(
    formData.get("serviceDescription") ?? "",
  ).trim();

  const result = await runAction(async () => {
    await assertStaff();
    if (!(value > 0)) {
      throw new ValidationError("Informe um valor maior que zero");
    }
    if (!effectiveDate) throw new ValidationError("Informe a data de emissão");
    if (!serviceDescription) {
      throw new ValidationError("Informe a descrição do serviço");
    }
    const rental = await container.rentals.getById(rentalId); // 404 if missing
    await container.billing.issueInvoice({
      customerId: rental.customer.id,
      rentalId,
      serviceDescription,
      value,
      effectiveDate,
    });
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

// Cancel an issued invoice (NFS-e) at the provider.
export async function cancelInvoiceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.billing.cancelInvoice(String(formData.get("invoiceId") ?? ""));
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

// Delete a charge on both sides (provider + local). Only non-paid charges can
// be deleted at Asaas; a paid one only when it's manual (local entry).
export async function deleteChargeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const paymentId = String(formData.get("paymentId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.billing.deleteCharge(paymentId);
    // Comprovantes vão junto (banco + bucket), sem órfão.
    await container.documents.deleteByOwner("PAYMENT", paymentId);
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

// Toggle rent auto-billing (confirmed in the UI, showing the next charge date).
export async function setAutoBillingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const enabled = formData.get("enabled") === "true";
  // Canal confirmado no modal: pelo Asaas (fatura/pix do gateway) ou fora dele.
  const channel: ChargeChannel =
    String(formData.get("channel") ?? "") === "manual" ? "manual" : "asaas";

  const result = await runAction(async () => {
    await assertStaff();
    await container.rentals.setAutoBilling(rentalId, enabled, channel);
  });

  if (!result.ok) return result;

  // Enabling: create the FIRST charge for the date staff confirmed in the modal,
  // right away. Subsequent charges follow by periodicity (the scheduler anchors
  // on this one). Best-effort + deduped, so a hiccup never blocks enabling.
  if (enabled) {
    const firstDueDate = String(formData.get("firstDueDate") ?? "").trim();
    if (firstDueDate) {
      try {
        const rental = await container.rentals.getById(rentalId);
        const exists = await container.billing.hasRentChargeOn(
          rentalId,
          new Date(firstDueDate),
        );
        if (!exists) {
          await container.billing.createCharge({
            channel,
            rentalId,
            customerId: rental.customer.id,
            purpose: "RENT",
            method: rental.paymentMethod ?? "PIX",
            amount: rateOn(rental, new Date(firstDueDate)),
            dueDate: firstDueDate,
            description: buildChargeDescription({
              purpose: "RENT",
              ratePeriod: rental.ratePeriod,
              vehicle: rental.vehicle,
              code: rental.code,
            }),
          });
        }
      } catch (error) {
        console.warn("[rent-billing] first charge on enable failed:", error);
      }
    }
  }

  revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

export async function deleteRentalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("rentalId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    const docs = await container.documents.listByOwner("RENTAL", id);
    for (const doc of docs) {
      await container.documents.delete(doc.id);
    }
    await container.rentals.delete(id);
  });

  if (!result.ok) return result;

  revalidatePath("/gestao/locacoes");
  revalidatePath("/gestao/documentos");
  redirect("/gestao/locacoes");
}

// Dias da semana em que a diária não cobra (ex.: domingo) — a automação pula.
export async function setBillingSkipWeekdaysAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const weekdays = formData.getAll("skipWeekday").map((v) => Number(v));

  const result = await runAction(async () => {
    await assertStaff();
    await container.rentals.setBillingSkipWeekdays(rentalId, weekdays, {
      today: todayCalendarInBrasilia(),
      reasonFor: weekdayLabel,
    });
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

// Abona um dia da diária (ex.: descontado por manutenção) — não é cobrado nem
// conta no saldo.
export async function addWaivedDayAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const date = String(formData.get("date") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim() || null;
  const showInReport = formData.get("showInReport") === "on";

  const result = await runAction(async () => {
    await assertStaff();
    await container.rentals.addBillingWaivedDay(rentalId, {
      date,
      reason,
      showInReport,
    });
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

export async function removeWaivedDayAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const date = String(formData.get("date") ?? "").trim();

  const result = await runAction(async () => {
    await assertStaff();
    await container.rentals.removeBillingWaivedDay(rentalId, date);
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

// De quando a conciliação da diária conta (vazio = a partir da 1ª cobrança).
export async function setRentReconcileFromAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const from = String(formData.get("from") ?? "").trim() || null;

  const result = await runAction(async () => {
    await assertStaff();
    await container.rentals.setRentReconcileFrom(rentalId, from);
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

// Pix recebido fora do gateway: lança só valor e dia; a baixa nas cobranças de
// aluguel é distribuída pelo serviço (da mais antiga para a frente).
export async function registerRentReceiptAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");

  const result = await runAction(async () => {
    const staff = await assertStaff();
    await container.rentReceipts.register({
      rentalId,
      amount: Number(formData.get("amount")),
      receivedAt: String(formData.get("receivedAt") ?? "").trim(),
      notes: String(formData.get("notes") ?? ""),
      createdByUserId: staff.id,
    });
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

// Pix lançado errado: as baixas que ele dava são refeitas sem ele.
export async function deleteRentReceiptAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.rentReceipts.remove(String(formData.get("receiptId") ?? ""));
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

// Novo valor a partir de uma data (diária e parte para débito). Só acrescenta
// trecho no fim da linha do tempo — o passado não se reescreve por aqui.
export async function addRateSegmentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.rentals.addRateSegment(rentalId, {
      from: String(formData.get("from") ?? "").trim(),
      rate: Number(formData.get("rate")),
      ratePeriod: String(formData.get("ratePeriod") ?? ""),
      debtShare: Number(formData.get("debtShare") || 0),
      debtSharePeriod: String(formData.get("debtSharePeriod") ?? ""),
    });
    // Troca de periodicidade pode ter acerto (ex.: as diárias de um mês que
    // virou diária): sai na hora se a cobrança automática estiver ligada.
    const rental = await container.rentals.getById(rentalId);
    if (rental.autoBillingEnabled && rental.status === "ACTIVE") {
      await billRental(rental);
    }
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

// Desfaz o último trecho (lançado errado).
export async function removeLastRateSegmentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.rentals.removeLastRateSegment(rentalId);
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

// Desconto em dinheiro no aluguel (ex.: manutenção paga pelo locatário
// abatida da semana). Conta como pagamento na conciliação e no extrato.
export async function addRentCreditAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.rentals.addRentCredit(rentalId, {
      date: String(formData.get("date") ?? "").trim(),
      amount: Number(formData.get("amount")),
      reason: String(formData.get("reason") ?? ""),
      showInReport: formData.get("showInReport") === "on",
    });
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}

export async function removeRentCreditAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.rentals.removeRentCredit(
      rentalId,
      String(formData.get("creditId") ?? ""),
    );
  });

  if (result.ok) revalidatePath(`/gestao/locacoes/${rentalId}`);
  return result;
}
