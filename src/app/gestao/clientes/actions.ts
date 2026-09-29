"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { runAction, type ActionState } from "@/lib/action-result";
import { assertStaff, getStaff } from "@/lib/staff-auth";
import { hitRateLimit } from "@/lib/rate-limit";
import { ValidationError } from "@/core/shared/errors";
import type { CreateCustomerInput } from "@/core/customers/customer.dto";
import {
  CUSTOMERS_PAGE_SIZE,
  DEFAULT_NATIONALITY,
  type Customer,
} from "@/core/customers/customer.entity";
import type { PixKeyType } from "@/core/reimbursements/reimbursement.entity";
import type { PixKeyPreview } from "@/lib/wallet-preview";

/** Fetches a page of customers for the infinite-scroll list. */
export async function fetchCustomersPage(input: {
  page: number;
  search?: string;
  testFilter?: "all" | "real" | "test";
  statusFilter?: "all" | "active" | "prospect";
}): Promise<{ items: Customer[]; hasMore: boolean }> {
  const page = await container.customers.list({
    search: input.search || undefined,
    testFilter: input.testFilter,
    statusFilter: input.statusFilter,
    page: input.page,
    pageSize: CUSTOMERS_PAGE_SIZE,
  });
  return { items: page.items, hasMore: page.page < page.totalPages };
}

function readCustomerInput(formData: FormData): CreateCustomerInput {
  return {
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    phone: String(formData.get("phone") ?? ""),
    document: String(formData.get("document") ?? ""),
    // Assumed for now (see DEFAULT_NATIONALITY); column kept for flexibility.
    nationality: DEFAULT_NATIONALITY,
    maritalStatus: String(formData.get("maritalStatus") ?? ""),
    profession: String(formData.get("profession") ?? ""),
    birthDate: String(formData.get("birthDate") ?? ""),
    rg: String(formData.get("rg") ?? ""),
    emergencyContactName: String(formData.get("emergencyContactName") ?? ""),
    emergencyContactRelation: String(
      formData.get("emergencyContactRelation") ?? "",
    ),
    emergencyContactPhone: String(formData.get("emergencyContactPhone") ?? ""),
    emergencyContactEmail: String(formData.get("emergencyContactEmail") ?? ""),
    addressLine: String(formData.get("addressLine") ?? ""),
    addressNumber: String(formData.get("addressNumber") ?? ""),
    neighborhood: String(formData.get("neighborhood") ?? ""),
    complement: String(formData.get("complement") ?? ""),
    city: String(formData.get("city") ?? ""),
    state: String(formData.get("state") ?? ""),
    zip: String(formData.get("zip") ?? ""),
  };
}

/**
 * Regrava as notificações do cliente no Asaas — só no clique do "Salvar"
 * (o card manda a configuração inteira, como está na tela).
 */
export async function updateCustomerNotificationsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const customerId = String(formData.get("customerId") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    const parsed = JSON.parse(String(formData.get("payload") ?? "[]")) as
      | Array<Record<string, unknown>>
      | null;
    const notifications = (parsed ?? []).map((n) => ({
      id: String(n.id ?? ""),
      enabled: Boolean(n.enabled),
      emailEnabledForCustomer: Boolean(n.emailEnabledForCustomer),
      smsEnabledForCustomer: Boolean(n.smsEnabledForCustomer),
      whatsappEnabledForCustomer: Boolean(n.whatsappEnabledForCustomer),
      phoneCallEnabledForCustomer: Boolean(n.phoneCallEnabledForCustomer),
      scheduleOffset: Number(n.scheduleOffset ?? 0) || 0,
    }));
    await container.billing.updateNotifications(customerId, notifications);
  });
  if (result.ok) revalidatePath(`/gestao/clientes/${customerId}`);
  return result;
}

export async function createCustomerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let customerId: string | null = null;
  const leadId = String(formData.get("leadId") ?? "").trim();

  const result = await runAction(async () => {
    const staff = await assertStaff();
    const customer = await container.customers.create(
      readCustomerInput(formData),
    );
    customerId = customer.id;
    // Conversão de lead: liga ao cliente + marca WON (só quando veio de um lead).
    if (leadId) {
      await container.crm.linkLeadToCustomer(leadId, customer.id, staff.id);
    }
  });

  if (!result.ok) return result;

  // Create the customer on Asaas too (no lazy) so it's NF-ready from the start.
  // Best-effort: a provider outage must never block creating locally.
  try {
    if (customerId) await container.billing.pushCustomerToAsaas(customerId);
  } catch (error) {
    console.warn("[asaas] pushCustomerToAsaas (create) failed:", error);
  }

  revalidatePath("/gestao/clientes");
  if (leadId) {
    revalidatePath("/gestao/crm");
    revalidatePath(`/gestao/crm/${leadId}`);
  }
  redirect(`/gestao/clientes/${customerId}`);
}

export async function updateCustomerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("customerId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.customers.update(id, readCustomerInput(formData));
  });

  if (!result.ok) return result;

  // Keep the linked Asaas customer in sync (our profile → Asaas), so it stays
  // complete enough to issue NF. Best-effort: a provider outage must never block
  // saving locally.
  try {
    await container.billing.pushCustomerToAsaas(id);
  } catch (error) {
    console.warn("[asaas] pushCustomerToAsaas failed:", error);
  }

  revalidatePath("/gestao/clientes");
  revalidatePath(`/gestao/clientes/${id}`);
  redirect(`/gestao/clientes/${id}`);
}

/** Save/update the customer's CNH from the customer detail (inline, no redirect). */
export async function saveCustomerCnhAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("customerId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.customers.updateCnh(id, {
      driverLicense: String(formData.get("driverLicense") ?? ""),
      driverLicenseIssuedAt: new Date(
        String(formData.get("driverLicenseIssuedAt") ?? ""),
      ),
      driverLicenseValidUntil: new Date(
        String(formData.get("driverLicenseValidUntil") ?? ""),
      ),
    });
  });

  if (result.ok) revalidatePath(`/gestao/clientes/${id}`);
  return result;
}

/** Link an existing local customer to its Asaas counterpart (same CPF). */
export async function linkAsaasCustomerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const result = await runAction(async () => {
    await assertStaff();
    await container.customers.linkAsaasCustomer(
      String(formData.get("customerId") ?? ""),
      String(formData.get("asaasCustomerId") ?? ""),
    );
  });

  if (result.ok) revalidatePath("/gestao/clientes");
  return result;
}

/** Import an Asaas-only customer into the local base (linked on creation). */
export async function importAsaasCustomerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let customerId: string | null = null;

  const result = await runAction(async () => {
    await assertStaff();
    const customer = await container.customers.importFromAsaas({
      name: String(formData.get("name") ?? ""),
      document: String(formData.get("document") ?? ""),
      email: String(formData.get("email") ?? "").trim() || null,
      phone: String(formData.get("phone") ?? "").trim() || null,
      asaasCustomerId: String(formData.get("asaasCustomerId") ?? ""),
    });
    customerId = customer.id;
  });

  if (!result.ok) return result;

  revalidatePath("/gestao/clientes");
  // Stub created from Asaas data — send staff straight to fill in the rest.
  redirect(`/gestao/clientes/${customerId}/editar`);
}

// Link an existing Asaas invoice to one of the customer's rentals (backfill).
export async function linkInvoiceToRentalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const customerId = String(formData.get("customerId") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    const rentalId = String(formData.get("rentalId") ?? "");
    if (!rentalId) throw new ValidationError("Selecione uma locação");
    await container.billing.linkInvoiceToRental(
      String(formData.get("invoiceId") ?? ""),
      rentalId,
    );
  });

  if (result.ok) revalidatePath(`/gestao/clientes/${customerId}`);
  return result;
}

export async function linkChargeToRentalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const customerId = String(formData.get("customerId") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    const rentalId = String(formData.get("rentalId") ?? "");
    if (!rentalId) throw new ValidationError("Selecione uma locação");
    await container.billing.linkChargeToRental(
      String(formData.get("chargeId") ?? ""),
      rentalId,
    );
  });

  if (result.ok) revalidatePath(`/gestao/clientes/${customerId}`);
  return result;
}

export async function toggleCustomerMetricsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("customerId") ?? "");
  const exclude = formData.get("exclude") != null;

  const result = await runAction(async () => {
    await assertStaff();
    await container.customers.setExcludeFromMetrics(id, exclude);
  });

  if (result.ok) revalidatePath(`/gestao/clientes/${id}`);
  return result;
}

export async function toggleCustomerTestAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("customerId") ?? "");
  const isTest = formData.get("isTest") != null;

  const result = await runAction(async () => {
    await assertStaff();
    await container.customers.setTest(id, isTest);
  });

  if (result.ok) {
    revalidatePath(`/gestao/clientes/${id}`);
    revalidatePath("/gestao/clientes");
  }
  return result;
}

export async function previewCustomerWalletPixAction(
  type: string,
  key: string,
): Promise<PixKeyPreview> {
  const staff = await getStaff();
  if (!staff) return { ok: false, error: "Apenas usuários da gestão" };
  // Throttle the DICT lookup (external, per-staff) to prevent key enumeration.
  const rl = hitRateLimit(`dict:staff:${staff.id}`, {
    limit: 20,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return { ok: false, error: "Muitas consultas. Aguarde um instante." };
  }
  const owner = await container.wallet.previewPixKey(type as PixKeyType, key);
  if (!owner) {
    return {
      ok: false,
      error: "Não encontramos essa chave. Confira o tipo e o número.",
    };
  }
  return {
    ok: true,
    ownerName: owner.ownerName,
    bank: owner.bank ?? undefined,
    ownerDocument: owner.ownerDocument ?? undefined,
  };
}

export async function addCustomerWalletPixAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const customerId = String(formData.get("customerId") ?? "");
  const pixKey = String(formData.get("pixKey") ?? "");
  const pixKeyType = String(formData.get("pixKeyType") ?? "CPF") as PixKeyType;
  const label = String(formData.get("label") ?? "");

  const result = await runAction(async () => {
    const staff = await assertStaff();
    // Adding validates the key via the DICT lookup too — throttle per staff.
    const rl = hitRateLimit(`dict:staff:${staff.id}`, {
      limit: 20,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      throw new ValidationError("Muitas consultas. Aguarde um instante.");
    }
    await container.wallet.addPixMethod({ customerId, pixKey, pixKeyType, label });
  });
  if (result.ok) revalidatePath(`/gestao/clientes/${customerId}`);
  return result;
}

export async function setDefaultCustomerWalletMethodAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const customerId = String(formData.get("customerId") ?? "");
  const methodId = String(formData.get("methodId") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    await container.wallet.setDefault(customerId, methodId);
  });
  if (result.ok) revalidatePath(`/gestao/clientes/${customerId}`);
  return result;
}

export async function removeCustomerWalletMethodAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const customerId = String(formData.get("customerId") ?? "");
  const methodId = String(formData.get("methodId") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    await container.wallet.remove(customerId, methodId);
  });
  if (result.ok) revalidatePath(`/gestao/clientes/${customerId}`);
  return result;
}

export async function deleteCustomerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("customerId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    // Remove the customer's documents first (files + rows), so nothing is
    // orphaned in the storage bucket.
    const docs = await container.documents.listByOwner("CUSTOMER", id);
    for (const doc of docs) {
      await container.documents.delete(doc.id);
    }
    await container.customers.delete(id);
  });

  if (!result.ok) return result;

  revalidatePath("/gestao/clientes");
  revalidatePath("/gestao/documentos");
  redirect("/gestao/clientes");
}
