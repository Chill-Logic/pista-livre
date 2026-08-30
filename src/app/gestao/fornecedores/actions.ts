"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { runAction, type ActionState } from "@/lib/action-result";
import { assertStaff } from "@/lib/staff-auth";
import type { SupplierInput } from "@/core/suppliers/supplier.dto";

function readSupplier(formData: FormData): SupplierInput {
  return {
    name: String(formData.get("name") ?? ""),
    scope: formData.get("scope") as never,
    monthlyAmount: Number(formData.get("monthlyAmount") ?? 0),
    active: formData.get("active") != null,
  };
}

export async function createSupplierAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let id: string | null = null;
  const result = await runAction(async () => {
    await assertStaff();
    const s = await container.suppliers.create(readSupplier(formData));
    id = s.id;
  });
  if (!result.ok) return result;
  revalidatePath("/gestao/fornecedores");
  redirect(`/gestao/fornecedores/${id}`);
}

export async function updateSupplierAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("supplierId") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    await container.suppliers.update(id, readSupplier(formData));
  });
  if (result.ok) {
    revalidatePath("/gestao/fornecedores");
    revalidatePath(`/gestao/fornecedores/${id}`);
    revalidatePath("/gestao"); // painel usa os custos
  }
  return result;
}

export async function deleteSupplierAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("supplierId") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    await container.suppliers.delete(id);
  });
  if (!result.ok) return result;
  revalidatePath("/gestao/fornecedores");
  redirect("/gestao/fornecedores");
}

export async function linkVehicleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const supplierId = String(formData.get("supplierId") ?? "");
  const vehicleId = String(formData.get("vehicleId") ?? "");
  const amount = Number(formData.get("monthlyAmount") ?? 0);
  const result = await runAction(async () => {
    await assertStaff();
    await container.suppliers.link(supplierId, vehicleId, amount);
  });
  if (result.ok) {
    revalidatePath(`/gestao/fornecedores/${supplierId}`);
    revalidatePath(`/gestao/veiculos/${vehicleId}`);
    revalidatePath("/gestao");
  }
  return result;
}

export async function unlinkVehicleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const supplierId = String(formData.get("supplierId") ?? "");
  const vehicleId = String(formData.get("vehicleId") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    await container.suppliers.unlink(supplierId, vehicleId);
  });
  if (result.ok) {
    revalidatePath(`/gestao/fornecedores/${supplierId}`);
    revalidatePath(`/gestao/veiculos/${vehicleId}`);
    revalidatePath("/gestao");
  }
  return result;
}

/** Propagate a value to the selected linked vehicles (or all if none picked). */
export async function propagateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const supplierId = String(formData.get("supplierId") ?? "");
  const amount = Number(formData.get("monthlyAmount") ?? 0);
  const vehicleIds = formData.getAll("vehicleIds").map(String).filter(Boolean);
  const result = await runAction(async () => {
    await assertStaff();
    await container.suppliers.propagate(supplierId, vehicleIds, amount);
  });
  if (result.ok) {
    revalidatePath(`/gestao/fornecedores/${supplierId}`);
    revalidatePath("/gestao");
  }
  return result;
}
