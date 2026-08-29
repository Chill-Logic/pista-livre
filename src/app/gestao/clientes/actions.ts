"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { runAction, type ActionState } from "@/lib/action-result";
import type { CreateCustomerInput } from "@/core/customers/customer.dto";
import {
  CUSTOMERS_PAGE_SIZE,
  DEFAULT_NATIONALITY,
  type Customer,
} from "@/core/customers/customer.entity";

/** Fetches a page of customers for the infinite-scroll list. */
export async function fetchCustomersPage(input: {
  page: number;
  search?: string;
}): Promise<{ items: Customer[]; hasMore: boolean }> {
  const page = await container.customers.list({
    search: input.search || undefined,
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
    rg: String(formData.get("rg") ?? ""),
    addressLine: String(formData.get("addressLine") ?? ""),
    addressNumber: String(formData.get("addressNumber") ?? ""),
    neighborhood: String(formData.get("neighborhood") ?? ""),
    complement: String(formData.get("complement") ?? ""),
    city: String(formData.get("city") ?? ""),
    state: String(formData.get("state") ?? ""),
    zip: String(formData.get("zip") ?? ""),
  };
}

export async function createCustomerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let customerId: string | null = null;

  const result = await runAction(async () => {
    const customer = await container.customers.create(
      readCustomerInput(formData),
    );
    customerId = customer.id;
  });

  if (!result.ok) return result;

  revalidatePath("/gestao/clientes");
  redirect(`/gestao/clientes/${customerId}`);
}

export async function updateCustomerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("customerId") ?? "");

  const result = await runAction(async () => {
    await container.customers.update(id, readCustomerInput(formData));
  });

  if (!result.ok) return result;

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

export async function deleteCustomerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("customerId") ?? "");

  const result = await runAction(async () => {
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
