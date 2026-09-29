"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { assertStaff } from "@/lib/staff-auth";
import { ValidationError } from "@/core/shared/errors";
import { runAction, type ActionState } from "@/lib/action-result";
import type {
  SignerChannel,
  SignerInput,
  SignerRole,
} from "@/core/signatures/signature-request.entity";

function revalidateAll(id?: string): void {
  revalidatePath("/gestao/assinaturas");
  if (id) revalidatePath(`/gestao/assinaturas/${id}`);
}

/**
 * Torna um PDF já anexado assinável — cria o pedido em RASCUNHO e leva o
 * operador direto para a configuração.
 */
export async function createSignatureRequestAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const documentId = String(formData.get("documentId") ?? "");
  const name = String(formData.get("name") ?? "");

  let newId = "";
  const result = await runAction(async () => {
    const staff = await assertStaff();
    const request = await container.signatureRequests.createForDocument({
      documentId,
      name,
      createdByUserId: staff.id,
    });
    newId = request.id;
  });

  if (!result.ok) return result;
  revalidateAll();
  redirect(`/gestao/assinaturas/${newId}`);
}

export async function updateSignatureRequestAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("id") ?? "");
  const deadline = String(formData.get("deadlineAt") ?? "").trim();

  const result = await runAction(async () => {
    await assertStaff();
    await container.signatureRequests.update(id, {
      name: String(formData.get("name") ?? ""),
      message: String(formData.get("message") ?? "").trim() || null,
      // <input type="date"> dá só o dia; fixamos o fim do dia em UTC para o
      // prazo não vencer de manhã por causa do fuso.
      deadlineAt: deadline ? new Date(`${deadline}T23:59:59.000Z`) : null,
      remindInterval: Number(formData.get("remindInterval") ?? 3),
      autoClose: formData.get("autoClose") != null,
    });
  });

  if (result.ok) revalidateAll(id);
  return result;
}

/**
 * A tela manda a lista INTEIRA de signatários (campos paralelos, mesma ordem).
 * A posição na lista é a ordem de assinatura quando o operador não informa uma.
 */
export async function setSignersAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("id") ?? "");

  const names = formData.getAll("signerName").map(String);
  const emails = formData.getAll("signerEmail").map(String);
  const phones = formData.getAll("signerPhone").map(String);
  const documents = formData.getAll("signerDocument").map(String);
  const orders = formData.getAll("signerOrder").map(String);
  const roles = formData.getAll("signerRole").map(String);
  const notifies = formData.getAll("signerNotify").map(String);
  const customerIds = formData.getAll("signerCustomerId").map(String);
  const userIds = formData.getAll("signerUserId").map(String);

  const signers: SignerInput[] = names
    .map((name, i) => ({
      name,
      email: emails[i] ?? "",
      phone: phones[i] || null,
      documentation: documents[i] || null,
      order: Number(orders[i] ?? i + 1) || i + 1,
      role: (roles[i] || "SIGN") as SignerRole,
      notify: (notifies[i] || "EMAIL") as SignerChannel,
      customerId: customerIds[i] || null,
      userId: userIds[i] || null,
    }))
    // Linha em branco = o operador adicionou e não preencheu; ignora.
    .filter((s) => s.name.trim() || s.email.trim());

  const result = await runAction(async () => {
    await assertStaff();
    await container.signatureRequests.setSigners(id, signers);
  });

  if (result.ok) revalidateAll(id);
  return result;
}

/**
 * O único ponto que fala com o provedor. Chega aqui só depois de o operador
 * confirmar no modal — e o serviço revalida os bloqueios no servidor.
 */
export async function sendSignatureRequestAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("id") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.signatureRequests.send(id);
  });

  if (result.ok) revalidateAll(id);
  return result;
}

/**
 * Confirmação MANUAL da assinatura — o contrato assinado no papel/WhatsApp.
 * Mesmo efeito do webhook: locação vai a SIGNED, o cadastro vira cliente e o
 * lead é fechado como ganho.
 */
export async function confirmSignedSignatureRequestAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("id") ?? "");
  const result = await runAction(async () => {
    const staff = await assertStaff();
    await container.signatureRequests.confirmSignedManually(id, staff.id);
  });
  if (result.ok) {
    revalidatePath(`/gestao/assinaturas/${id}`);
    revalidatePath("/gestao/assinaturas");
    revalidatePath("/gestao/locacoes");
    revalidatePath("/gestao/crm");
  }
  return result;
}

export async function cancelSignatureRequestAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("id") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.signatureRequests.cancel(id);
  });

  if (result.ok) revalidateAll(id);
  return result;
}

export async function deleteSignatureRequestAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("id") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.signatureRequests.remove(id);
  });

  if (!result.ok) return result;
  revalidateAll();
  redirect("/gestao/assinaturas");
}

export async function notifySignerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("id") ?? "");
  const signerId = String(formData.get("signerId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.signatureRequests.notifySigner(id, signerId);
  });

  if (result.ok) revalidateAll(id);
  return result;
}

/**
 * Vincula um envelope do Clicksign a PDFs nossos, DOCUMENTO A DOCUMENTO — um
 * envelope pode ter N. A tela manda listas paralelas: para cada documento do
 * provedor, o PDF nosso escolhido (vazio = não vincular aquele).
 */
export async function importEnvelopeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const externalId = String(formData.get("externalId") ?? "");
  const remoteIds = formData.getAll("remoteDocumentId").map(String);
  const localIds = formData.getAll("documentId").map(String);

  const documents = remoteIds
    .map((externalDocumentId, i) => ({
      externalDocumentId,
      documentId: localIds[i] ?? "",
    }))
    .filter((pair) => pair.externalDocumentId && pair.documentId);

  let firstId = "";
  const result = await runAction(async () => {
    await assertStaff();
    if (!documents.length) {
      throw new ValidationError(
        "Escolha o PDF correspondente a ao menos um documento",
      );
    }
    // Um PDF nosso não pode atender dois documentos do envelope.
    const chosen = documents.map((d) => d.documentId);
    if (new Set(chosen).size !== chosen.length) {
      throw new ValidationError("O mesmo PDF foi escolhido mais de uma vez");
    }
    const created = await container.signatureRequests.importFromProvider({
      externalId,
      documents,
    });
    firstId = created[0]?.id ?? "";
  });

  if (!result.ok) return result;
  revalidateAll();
  redirect(firstId ? `/gestao/assinaturas/${firstId}` : "/gestao/assinaturas");
}

/**
 * Desfaz o vínculo: apaga o pedido AQUI e deixa o envelope como está no
 * provedor. É a saída para um vínculo retroativo errado — e a única saída de um
 * pedido enviado cujo envelope o provedor não deixa cancelar.
 */
export async function unlinkSignatureRequestAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("id") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.signatureRequests.unlink(id);
  });

  if (!result.ok) return result;
  revalidateAll();
  redirect("/gestao/assinaturas");
}
