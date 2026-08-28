"use server";

import { revalidatePath } from "next/cache";
import { container } from "@/infra/container";
import { ValidationError } from "@/core/shared/errors";
import { runAction, type ActionState } from "@/lib/action-result";
import type { DocumentOwnerType } from "@/core/documents/document.entity";

function ownerPath(ownerType: DocumentOwnerType, ownerId: string): string {
  switch (ownerType) {
    case "VEHICLE":
      return `/gestao/veiculos/${ownerId}`;
    case "CUSTOMER":
      return `/gestao/clientes/${ownerId}`;
    case "RENTAL":
      return `/gestao/locacoes/${ownerId}`;
  }
}

// Refresh both the owner's page and the global documents browser.
function revalidateAfterChange(
  ownerType: DocumentOwnerType,
  ownerId: string,
): void {
  revalidatePath(ownerPath(ownerType, ownerId));
  revalidatePath("/gestao/documentos");
}

/** Polymorphic: attaches a document to any owner via ownerType + ownerId. */
export async function attachDocumentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const ownerType = String(formData.get("ownerType") ?? "") as DocumentOwnerType;
  const ownerId = String(formData.get("ownerId") ?? "");
  const categoryId = (formData.get("categoryId") as string) || null;
  const file = formData.get("file");

  const result = await runAction(async () => {
    if (!(file instanceof File) || file.size === 0) {
      throw new ValidationError("Selecione um arquivo para enviar");
    }
    const body = Buffer.from(await file.arrayBuffer());
    await container.documents.attach({
      ownerType,
      ownerId,
      categoryId,
      filename: file.name,
      contentType: file.type,
      body,
    });
  });

  if (result.ok) revalidateAfterChange(ownerType, ownerId);
  return result;
}

/** Re-categorise and/or replace a document's file. */
export async function updateDocumentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const documentId = String(formData.get("documentId") ?? "");
  const ownerType = String(formData.get("ownerType") ?? "") as DocumentOwnerType;
  const ownerId = String(formData.get("ownerId") ?? "");
  const categoryId = (formData.get("categoryId") as string) || null;
  const file = formData.get("file");

  const result = await runAction(async () => {
    const hasFile = file instanceof File && file.size > 0;
    await container.documents.update(documentId, {
      categoryId,
      file: hasFile
        ? {
            filename: file.name,
            contentType: file.type,
            body: Buffer.from(await file.arrayBuffer()),
          }
        : undefined,
    });
  });

  if (result.ok) revalidateAfterChange(ownerType, ownerId);
  return result;
}

export async function deleteDocumentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const documentId = String(formData.get("documentId") ?? "");
  const ownerType = String(formData.get("ownerType") ?? "") as DocumentOwnerType;
  const ownerId = String(formData.get("ownerId") ?? "");

  const result = await runAction(async () => {
    await container.documents.delete(documentId);
  });

  if (result.ok) revalidateAfterChange(ownerType, ownerId);
  return result;
}
