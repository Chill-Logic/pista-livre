"use server";

import { revalidatePath } from "next/cache";
import { container } from "@/infra/container";
import { ConflictError, ValidationError } from "@/core/shared/errors";
import { runAction, type ActionState } from "@/lib/action-result";
import { assertStaff } from "@/lib/staff-auth";
import type { DocumentOwnerType } from "@/core/documents/document.entity";

function ownerPath(ownerType: DocumentOwnerType, ownerId: string): string {
  switch (ownerType) {
    case "VEHICLE":
      return `/gestao/veiculos/${ownerId}`;
    case "CUSTOMER":
      return `/gestao/clientes/${ownerId}`;
    case "RENTAL":
      return `/gestao/locacoes/${ownerId}`;
    case "INSPECTION":
      // Inspection photos are managed via the inspection flow, not this path.
      return "/gestao/veiculos";
    case "MAINTENANCE":
      return `/gestao/manutencoes/${ownerId}`;
    case "SUPPLIER":
      return `/gestao/fornecedores/${ownerId}`;
    case "COMPANY":
      return "/gestao/empresa";
    case "LEAD":
      return `/gestao/crm/${ownerId}`;
    case "LEAD_ACTIVITY":
      // Anexos de atividade são gerenciados na tela do lead, não no browser.
      return "/gestao/crm";
    case "PROPOSAL":
      // PDF de proposta avulsa — a lista é a tela dela.
      return "/gestao/propostas";
    case "REIMBURSEMENT":
      // Comprovante do pedido — aparece na fila de análise.
      return "/gestao/reembolsos";
    case "PAYMENT":
      // A cobrança não tem tela própria: ela aparece na locação e na ficha do
      // cliente, que o router.refresh() do diálogo já atualiza. Aqui fica a
      // tela de dinheiro, que é onde um anexo de pagamento também importa.
      return "/gestao/financeiro";
    case "DEBT":
    case "DEBT_PAYMENT":
      // Dívida e seus pagamentos só aparecem no Financeiro (card de débitos).
      return "/gestao/financeiro";
    case "CUSTOMER_DEBT":
      // O débito aparece na ficha do cliente, que o router.refresh() do
      // diálogo já atualiza.
      return "/gestao/clientes";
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

/**
 * Recusa apagar documento que tem pedido de assinatura. A FK do pedido é
 * CASCADE, então o delete levaria o pedido — e o histórico de quem assinou —
 * junto, sem aviso. A UI já esconde o botão; isto é a regra de verdade.
 */
async function assertNotInSignature(documentIds: string[]): Promise<void> {
  const requests = await container.signatureRequests.byDocumentIds(documentIds);
  if (!requests.length) return;
  throw new ConflictError(
    requests.length === 1
      ? "Este documento tem um pedido de assinatura. Exclua o pedido antes."
      : `${requests.length} dos documentos têm pedido de assinatura. Exclua os pedidos antes.`,
  );
}

/**
 * Bulk attach: many files at once, each with its own category. The client sends
 * `files` and `categoryIds` as parallel lists (same order). All-or-report — a
 * failure surfaces its message; files processed before it stay attached.
 */
export async function attachDocumentsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const ownerType = String(formData.get("ownerType") ?? "") as DocumentOwnerType;
  const ownerId = String(formData.get("ownerId") ?? "");
  const files = formData.getAll("files");
  const categoryIds = formData.getAll("categoryIds");
  // "1" = o operador marcou "assinável" para este arquivo (listas paralelas).
  const signables = formData.getAll("signable").map(String);

  const result = await runAction(async () => {
    const staff = await assertStaff();
    const hasAny = files.some((f) => f instanceof File && f.size > 0);
    if (!hasAny) {
      throw new ValidationError("Selecione ao menos um arquivo para enviar");
    }

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (!(file instanceof File) || file.size === 0) continue;
      const categoryId = String(categoryIds[i] ?? "") || null;
      const body = Buffer.from(await file.arrayBuffer());
      const doc = await container.documents.attach({
        ownerType,
        ownerId,
        categoryId,
        filename: file.name,
        contentType: file.type,
        body,
      });

      // Marcado como assinável: já nasce um pedido em RASCUNHO. Nada vai ao
      // provedor aqui — o envio continua sendo um passo explícito, depois de
      // configurar os signatários.
      if (signables[i] === "1") {
        await container.signatureRequests.createForDocument({
          documentId: doc.id,
          createdByUserId: staff.id,
        });
      }
    }
  });

  if (result.ok) revalidateAfterChange(ownerType, ownerId);
  return result;
}

/** Rename, re-categorise and/or replace a document's file. */
export async function updateDocumentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const documentId = String(formData.get("documentId") ?? "");
  const ownerType = String(formData.get("ownerType") ?? "") as DocumentOwnerType;
  const ownerId = String(formData.get("ownerId") ?? "");
  const categoryId = (formData.get("categoryId") as string) || null;
  const filename = formData.get("filename");
  const file = formData.get("file");

  const result = await runAction(async () => {
    await assertStaff();
    const hasFile = file instanceof File && file.size > 0;
    // Trocar os bytes de um documento em assinatura faria o que está aqui
    // divergir em silêncio do que o cliente assinou no provedor — pior que
    // apagar, porque nada quebra visivelmente. Renomear e recategorizar seguem
    // liberados: não mexem no arquivo.
    if (hasFile) await assertNotInSignature([documentId]);
    await container.documents.update(documentId, {
      categoryId,
      filename: typeof filename === "string" ? filename : undefined,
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

/**
 * Rename only — para as listas de anexo que não têm o diálogo de edição
 * completo (contratos, CRLV na locação, busca de documentos, anexos do CRM).
 */
export async function renameDocumentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const documentId = String(formData.get("documentId") ?? "");
  const ownerType = String(formData.get("ownerType") ?? "") as DocumentOwnerType;
  const ownerId = String(formData.get("ownerId") ?? "");
  const filename = String(formData.get("filename") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.documents.update(documentId, { filename });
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
    await assertStaff();
    await assertNotInSignature([documentId]);
    await container.documents.delete(documentId);
  });

  if (result.ok) revalidateAfterChange(ownerType, ownerId);
  return result;
}

/** Delete several documents at once (bank + storage). */
export async function deleteDocumentsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const ownerType = String(formData.get("ownerType") ?? "") as DocumentOwnerType;
  const ownerId = String(formData.get("ownerId") ?? "");
  const ids = formData.getAll("documentIds").map(String).filter(Boolean);

  const result = await runAction(async () => {
    await assertStaff();
    if (ids.length === 0) {
      throw new ValidationError("Selecione ao menos um documento");
    }
    await assertNotInSignature(ids);
    for (const id of ids) {
      await container.documents.delete(id);
    }
  });

  if (result.ok) revalidateAfterChange(ownerType, ownerId);
  return result;
}
