"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { signOut } from "@/lib/auth";
import { getCustomer } from "@/lib/customer-auth";
import { hitRateLimit } from "@/lib/rate-limit";
import { runAction, type ActionState } from "@/lib/action-result";
import { UnauthorizedError, ValidationError } from "@/core/shared/errors";
import type { Rental } from "@/core/rentals/rental.entity";
import type { InspectionPhotoInput } from "@/core/inspections/inspection.service";
import type { InspectionType } from "@/core/inspections/inspection.entity";
import type { PixKeyType } from "@/core/reimbursements/reimbursement.entity";
import type { PixKeyPreview } from "@/lib/wallet-preview";

function isClosed(status: Rental["status"]): boolean {
  return (
    status === "RETURNED" || status === "CANCELLED" || status === "WITHDRAWN"
  );
}

/** Load a rental and assert it belongs to the signed-in customer. */
async function ownRental(rentalId: string): Promise<{
  customerId: string;
  rental: Rental;
}> {
  const customer = await getCustomer();
  if (!customer) throw new UnauthorizedError("Sessão expirada");
  const rental = await container.rentals.getById(rentalId);
  if (rental.customer.id !== customer.id) {
    throw new UnauthorizedError("Locação não pertence a você");
  }
  return { customerId: customer.id, rental };
}

export async function createCustomerInspectionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const type = String(formData.get("type") || "FULL") as InspectionType;
  const mileageRaw = String(formData.get("mileage") ?? "").trim();
  const mileage = mileageRaw ? Number(mileageRaw) : null;
  const notes = String(formData.get("notes") ?? "").trim() || null;

  const result = await runAction(async () => {
    const { customerId, rental } = await ownRental(rentalId);
    if (isClosed(rental.status)) {
      throw new ValidationError("Locação encerrada — vistoria bloqueada");
    }

    const vehicle = await container.vehicles.getById(rental.vehicle.id);
    const requirements =
      await container.inspectionRequirements.listByVehicleType(vehicle.type.id);

    const photos: InspectionPhotoInput[] = [];
    const checks: { key: string; label: string; value: boolean }[] = [];
    const missing: string[] = [];

    if (type === "FULL") {
      for (const req of requirements) {
        if (req.kind === "PHOTO") {
          const file = formData.get(`photo_${req.key}`);
          if (file instanceof File && file.size > 0) {
            photos.push({
              key: req.key,
              label: req.label,
              filename: file.name,
              contentType: file.type,
              body: Buffer.from(await file.arrayBuffer()),
            });
          } else if (req.required) {
            missing.push(req.label);
          }
        } else if (req.kind === "CHECK") {
          checks.push({
            key: req.key,
            label: req.label,
            value: formData.get(`check_${req.key}`) != null,
          });
        }
      }
    }
    if (missing.length) {
      throw new ValidationError(
        `Fotos obrigatórias faltando: ${missing.join(", ")}`,
      );
    }

    await container.inspections.create({
      vehicleId: rental.vehicle.id,
      rentalId,
      type,
      performedBy: "LESSEE",
      performedByCustomerId: customerId,
      mileage,
      notes,
      photos,
      checks,
    });
  });

  if (!result.ok) return result;

  revalidatePath(`/area-cliente/locacoes/${rentalId}`);
  redirect(`/area-cliente/locacoes/${rentalId}`);
}

export async function deleteCustomerInspectionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const inspectionId = String(formData.get("inspectionId") ?? "");
  const rentalId = String(formData.get("rentalId") ?? "");

  const result = await runAction(async () => {
    const { customerId } = await ownRental(rentalId);
    const inspection = await container.inspections.getById(inspectionId);
    if (
      inspection.rentalId !== rentalId ||
      inspection.performedByCustomerId !== customerId
    ) {
      throw new UnauthorizedError("Você só pode excluir vistorias que fez");
    }
    await container.inspections.delete(inspectionId);
  });

  if (result.ok) revalidatePath(`/area-cliente/locacoes/${rentalId}`);
  return result;
}

export async function createCustomerMaintenanceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const description = String(formData.get("description") ?? "").trim();
  const cost = Number(formData.get("cost") ?? 0);
  const performedAtRaw = String(formData.get("performedAt") ?? "").trim();
  const files = formData.getAll("files");

  const result = await runAction(async () => {
    const { customerId, rental } = await ownRental(rentalId);
    if (isClosed(rental.status)) {
      throw new ValidationError("Locação encerrada — bloqueado");
    }
    if (!description) throw new ValidationError("Descreva a manutenção");
    if (!Number.isFinite(cost) || cost <= 0) {
      throw new ValidationError("Informe o valor pago");
    }
    const hasReceipt = files.some((f) => f instanceof File && f.size > 0);
    if (!hasReceipt) {
      throw new ValidationError("Anexe o recibo/comprovante da manutenção");
    }

    const maintenance = await container.maintenances.create({
      vehicleId: rental.vehicle.id,
      rentalId,
      type: "CORRECTIVE",
      performedAt: performedAtRaw ? new Date(performedAtRaw) : new Date(),
      services: [],
      cost,
      description,
      performedByCustomerId: customerId,
    });

    // Attach the receipt(s) under the "Recibo" category (fallback: first one).
    const categories =
      await container.documentCategories.listForOwner("MAINTENANCE");
    const receiptCat =
      categories.find((c) => c.slug === "recibo") ?? categories[0];
    if (receiptCat) {
      for (const file of files) {
        if (!(file instanceof File) || file.size === 0) continue;
        await container.documents.attach({
          ownerType: "MAINTENANCE",
          ownerId: maintenance.id,
          categoryId: receiptCat.id,
          filename: file.name,
          contentType: file.type,
          body: Buffer.from(await file.arrayBuffer()),
          uploadedByCustomerId: customerId,
        });
      }
    }
  });

  if (result.ok) revalidatePath(`/area-cliente/locacoes/${rentalId}`);
  return result;
}

export async function attachMaintenanceDocumentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const maintenanceId = String(formData.get("maintenanceId") ?? "");
  const categoryId = String(formData.get("categoryId") ?? "");
  const files = formData.getAll("files");

  const result = await runAction(async () => {
    const { customerId, rental } = await ownRental(rentalId);
    if (isClosed(rental.status)) {
      throw new ValidationError("Locação encerrada — bloqueado");
    }
    const maintenance = await container.maintenances.getById(maintenanceId);
    if (
      maintenance.rentalId !== rentalId ||
      maintenance.performedByCustomerId !== customerId
    ) {
      throw new UnauthorizedError("Manutenção não pertence a você");
    }
    const hasAny = files.some((f) => f instanceof File && f.size > 0);
    if (!hasAny) throw new ValidationError("Selecione ao menos um arquivo");

    // The customer picks the document type — validate it's a real MAINTENANCE
    // category (don't trust the client to send an arbitrary id).
    const categories =
      await container.documentCategories.listForOwner("MAINTENANCE");
    if (!categories.some((c) => c.id === categoryId)) {
      throw new ValidationError("Selecione o tipo do documento");
    }

    for (const file of files) {
      if (!(file instanceof File) || file.size === 0) continue;
      await container.documents.attach({
        ownerType: "MAINTENANCE",
        ownerId: maintenanceId,
        categoryId,
        filename: file.name,
        contentType: file.type,
        body: Buffer.from(await file.arrayBuffer()),
        uploadedByCustomerId: customerId,
      });
    }
  });

  if (result.ok) revalidatePath(`/area-cliente/locacoes/${rentalId}`);
  return result;
}

export async function requestReimbursementAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const maintenanceId = String(formData.get("maintenanceId") ?? "") || null;
  const walletMethodId = String(formData.get("walletMethodId") ?? "");
  const amount = Number(formData.get("amount") ?? 0);
  const reason = String(formData.get("reason") ?? "");
  const files = formData.getAll("files");

  const result = await runAction(async () => {
    const { customerId, rental } = await ownRental(rentalId);
    if (isClosed(rental.status)) {
      throw new ValidationError("Locação encerrada — reembolso indisponível");
    }

    // Destination comes from the customer's wallet (validated), never from the
    // client — re-derive the key/owner from the chosen method.
    if (!walletMethodId) {
      throw new ValidationError("Escolha uma chave pix cadastrada na carteira");
    }
    const method = await container.wallet.getOwned(walletMethodId, customerId);
    if (method.type !== "PIX" || !method.pixKey || !method.pixKeyType) {
      throw new ValidationError("Método de pagamento inválido");
    }

    // A maintenance-based refund is locked to that maintenance's cost — never
    // trust the amount from the client; re-derive it from the maintenance.
    let finalAmount = amount;
    if (maintenanceId) {
      const maintenance = await container.maintenances.getById(maintenanceId);
      if (
        maintenance.rentalId !== rentalId ||
        maintenance.performedByCustomerId !== customerId
      ) {
        throw new UnauthorizedError("Manutenção não pertence a você");
      }
      if (!maintenance.cost || maintenance.cost <= 0) {
        throw new ValidationError("Manutenção sem valor para reembolso");
      }
      finalAmount = maintenance.cost;
    }

    const request = await container.reimbursements.request({
      customerId,
      rentalId,
      maintenanceId,
      walletMethodId: method.id,
      pixOwnerName: method.ownerName,
      amount: finalAmount,
      reason,
      pixKey: method.pixKey,
      pixKeyType: method.pixKeyType,
    });

    // Comprovante OPCIONAL do próprio pedido — é o que o staff olha antes de
    // aprovar o pix. Anexado depois de criado porque o dono é o pedido.
    const attachable = files.filter(
      (f): f is File => f instanceof File && f.size > 0,
    );
    if (attachable.length > 0) {
      const categories =
        await container.documentCategories.listForOwner("REIMBURSEMENT");
      const receiptCat =
        categories.find((c) => c.slug === "recibo") ?? categories[0];
      for (const file of attachable) {
        await container.documents.attach({
          ownerType: "REIMBURSEMENT",
          ownerId: request.id,
          categoryId: receiptCat?.id,
          filename: file.name,
          contentType: file.type,
          body: Buffer.from(await file.arrayBuffer()),
          uploadedByCustomerId: customerId,
        });
      }
    }
  });

  if (result.ok) revalidatePath(`/area-cliente/locacoes/${rentalId}`);
  return result;
}

export async function previewWalletPixAction(
  type: string,
  key: string,
): Promise<PixKeyPreview> {
  const customer = await getCustomer();
  if (!customer) return { ok: false, error: "Sessão expirada" };
  // Throttle the DICT lookup (external, per-customer) to prevent enumeration.
  const rl = hitRateLimit(`dict:customer:${customer.id}`, {
    limit: 15,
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

export async function addWalletPixAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const pixKey = String(formData.get("pixKey") ?? "");
  const pixKeyType = String(formData.get("pixKeyType") ?? "CPF") as PixKeyType;
  const label = String(formData.get("label") ?? "");

  const result = await runAction(async () => {
    const customer = await getCustomer();
    if (!customer) throw new UnauthorizedError("Sessão expirada");
    // Adding validates via the DICT lookup too — throttle per customer.
    const rl = hitRateLimit(`dict:customer:${customer.id}`, {
      limit: 15,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      throw new ValidationError("Muitas consultas. Aguarde um instante.");
    }
    await container.wallet.addPixMethod({
      customerId: customer.id,
      pixKey,
      pixKeyType,
      label,
    });
  });

  if (result.ok) revalidatePath("/area-cliente");
  return result;
}

export async function setDefaultWalletMethodAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const methodId = String(formData.get("methodId") ?? "");
  const result = await runAction(async () => {
    const customer = await getCustomer();
    if (!customer) throw new UnauthorizedError("Sessão expirada");
    await container.wallet.setDefault(customer.id, methodId);
  });
  if (result.ok) revalidatePath("/area-cliente");
  return result;
}

export async function removeWalletMethodAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const methodId = String(formData.get("methodId") ?? "");
  const result = await runAction(async () => {
    const customer = await getCustomer();
    if (!customer) throw new UnauthorizedError("Sessão expirada");
    await container.wallet.remove(customer.id, methodId);
  });
  if (result.ok) revalidatePath("/area-cliente");
  return result;
}

export async function changeCustomerPasswordAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction(async () => {
    const customer = await getCustomer();
    if (!customer) throw new UnauthorizedError("Sessão expirada");
    await container.customers.changePassword({
      customerId: customer.id,
      currentPassword: String(formData.get("currentPassword") ?? ""),
      newPassword: String(formData.get("newPassword") ?? ""),
    });
  });
}

export async function customerLogoutAction(): Promise<void> {
  await signOut({ redirectTo: "/area-cliente/entrar" });
}
