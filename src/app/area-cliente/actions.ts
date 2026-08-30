"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { signOut } from "@/lib/auth";
import { getCustomer } from "@/lib/customer-auth";
import { runAction, type ActionState } from "@/lib/action-result";
import {
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@/core/shared/errors";
import type { Rental } from "@/core/rentals/rental.entity";
import type { InspectionPhotoInput } from "@/core/inspections/inspection.service";
import type { InspectionType } from "@/core/inspections/inspection.entity";
import type { PixKeyType } from "@/core/reimbursements/reimbursement.entity";

// Rental document categories a customer may attach — trivial, lessee-relevant
// things only (payment proofs, misc). Contracts/fiscal docs stay staff-only.
const CUSTOMER_DOC_SLUGS = ["comprovante-de-pagamento", "outro"];

function isClosed(status: Rental["status"]): boolean {
  return status === "RETURNED" || status === "CANCELLED";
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

export async function attachCustomerDocumentsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("ownerId") ?? "");
  const files = formData.getAll("files");
  const categoryIds = formData.getAll("categoryIds");

  const result = await runAction(async () => {
    const { customerId, rental } = await ownRental(rentalId);
    if (isClosed(rental.status)) {
      throw new ValidationError("Locação encerrada — anexos bloqueados");
    }

    const categories = await container.documentCategories.listForOwner("RENTAL");
    const allowed = new Set(
      categories.filter((c) => CUSTOMER_DOC_SLUGS.includes(c.slug)).map((c) => c.id),
    );

    const hasAny = files.some((f) => f instanceof File && f.size > 0);
    if (!hasAny) throw new ValidationError("Selecione ao menos um arquivo");

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (!(file instanceof File) || file.size === 0) continue;
      const categoryId = String(categoryIds[i] ?? "") || null;
      if (!categoryId || !allowed.has(categoryId)) {
        throw new ValidationError("Categoria não permitida para o cliente");
      }
      await container.documents.attach({
        ownerType: "RENTAL",
        ownerId: rentalId,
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

/** A customer may only touch documents they themselves uploaded. */
async function ownDocument(documentId: string, customerId: string) {
  const doc = await container.documents.findById(documentId);
  if (!doc) throw new NotFoundError("Document", documentId);
  if (doc.uploadedByCustomerId !== customerId) {
    throw new UnauthorizedError("Você só pode gerenciar o que enviou");
  }
  return doc;
}

export async function deleteCustomerDocumentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const documentId = String(formData.get("documentId") ?? "");
  const rentalId = String(formData.get("ownerId") ?? "");

  const result = await runAction(async () => {
    const { customerId, rental } = await ownRental(rentalId);
    if (isClosed(rental.status)) {
      throw new ValidationError("Locação encerrada — edição bloqueada");
    }
    await ownDocument(documentId, customerId);
    await container.documents.delete(documentId);
  });

  if (result.ok) revalidatePath(`/area-cliente/locacoes/${rentalId}`);
  return result;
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

export async function requestReimbursementAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const maintenanceId = String(formData.get("maintenanceId") ?? "") || null;
  const amount = Number(formData.get("amount") ?? 0);
  const reason = String(formData.get("reason") ?? "");
  const pixKey = String(formData.get("pixKey") ?? "");
  const pixKeyType = String(formData.get("pixKeyType") ?? "CPF") as PixKeyType;

  const result = await runAction(async () => {
    const { customerId, rental } = await ownRental(rentalId);
    if (isClosed(rental.status)) {
      throw new ValidationError("Locação encerrada — reembolso indisponível");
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

    await container.reimbursements.request({
      customerId,
      rentalId,
      maintenanceId,
      amount: finalAmount,
      reason,
      pixKey,
      pixKeyType,
    });
  });

  if (result.ok) revalidatePath(`/area-cliente/locacoes/${rentalId}`);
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
