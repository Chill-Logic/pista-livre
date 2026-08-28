"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { runAction, type ActionState } from "@/lib/action-result";
import type { CreateVehicleInput } from "@/core/vehicles/vehicle.dto";
import {
  VEHICLES_PAGE_SIZE,
  type Vehicle,
} from "@/core/vehicles/vehicle.entity";

/** Fetches a page of vehicles for the infinite-scroll list. */
export async function fetchVehiclesPage(input: {
  page: number;
  status?: string;
  typeSlug?: string;
  search?: string;
}): Promise<{ items: Vehicle[]; hasMore: boolean }> {
  const page = await container.vehicles.list({
    status: (input.status || undefined) as never,
    typeSlug: input.typeSlug || undefined,
    search: input.search || undefined,
    page: input.page,
    pageSize: VEHICLES_PAGE_SIZE,
  });
  return { items: page.items, hasMore: page.page < page.totalPages };
}

function readVehicleInput(formData: FormData): CreateVehicleInput {
  return {
    plate: String(formData.get("plate") ?? ""),
    brand: String(formData.get("brand") ?? ""),
    model: String(formData.get("model") ?? ""),
    year: Number(formData.get("year")),
    categoryId: String(formData.get("categoryId") ?? ""),
    color: (formData.get("color") as string) || null,
    chassis: String(formData.get("chassis") ?? ""),
    renavam: String(formData.get("renavam") ?? ""),
    rate: Number(formData.get("rate")),
    ratePeriod: formData.get("ratePeriod") as never,
    mileage: Number(formData.get("mileage") ?? 0),
  };
}

export async function createVehicleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let vehicleId: string | null = null;

  const result = await runAction(async () => {
    const vehicle = await container.vehicles.create(readVehicleInput(formData));
    vehicleId = vehicle.id;
  });

  if (!result.ok) return result;

  revalidatePath("/gestao/veiculos");
  redirect(`/gestao/veiculos/${vehicleId}`);
}

export async function updateVehicleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("vehicleId") ?? "");

  const result = await runAction(async () => {
    await container.vehicles.update(id, readVehicleInput(formData));
  });

  if (!result.ok) return result;

  revalidatePath("/gestao/veiculos");
  revalidatePath(`/gestao/veiculos/${id}`);
  redirect(`/gestao/veiculos/${id}`);
}

export async function deleteVehicleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("vehicleId") ?? "");

  const result = await runAction(async () => {
    // Remove the vehicle's documents first (files + rows), so nothing is
    // orphaned in the storage bucket.
    const docs = await container.documents.listByOwner("VEHICLE", id);
    for (const doc of docs) {
      await container.documents.delete(doc.id);
    }
    await container.vehicles.delete(id);
  });

  if (!result.ok) return result;

  revalidatePath("/gestao/veiculos");
  revalidatePath("/gestao/documentos");
  redirect("/gestao/veiculos");
}

export async function changeStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("vehicleId") ?? "");

  const result = await runAction(async () => {
    await container.vehicles.changeStatus(id, {
      status: formData.get("status") as never,
    });
  });

  if (result.ok) revalidatePath(`/gestao/veiculos/${id}`);
  return result;
}
