"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { assertStaff } from "@/lib/staff-auth";
import { runAction, type ActionState } from "@/lib/action-result";
import type { LeadStatus, LeadActivityType } from "@/core/crm/lead.entity";

export async function createCampaignLinkAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const result = await runAction(async () => {
    await assertStaff();
    await container.crm.createCampaignLink({
      label: String(formData.get("label") ?? ""),
      channel: String(formData.get("channel") ?? ""),
      utmSource: String(formData.get("utmSource") ?? ""),
      utmMedium: String(formData.get("utmMedium") ?? ""),
      utmCampaign: String(formData.get("utmCampaign") ?? ""),
      utmTerm: String(formData.get("utmTerm") ?? ""),
      utmContent: String(formData.get("utmContent") ?? ""),
      isTest: formData.get("isTest") != null,
    });
  });
  if (result.ok) revalidatePath("/gestao/crm/links");
  return result;
}

export async function deleteCampaignLinkAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const result = await runAction(async () => {
    await assertStaff();
    await container.crm.deleteCampaignLink(String(formData.get("linkId") ?? ""));
  });
  if (result.ok) revalidatePath("/gestao/crm/links");
  return result;
}

/** Limpa os leads de teste (sandbox) que poluem o funil. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function deleteTestLeadsAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  const result = await runAction(async () => {
    await assertStaff();
    await container.crm.deleteTestLeads();
  });
  if (result.ok) revalidatePath("/gestao/crm");
  return result;
}

export async function moveLeadStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("leadId") ?? "");
  const result = await runAction(async () => {
    const staff = await assertStaff();
    await container.crm.moveStatus(
      id,
      String(formData.get("status") ?? "") as LeadStatus,
      staff.id,
    );
  });
  if (result.ok) {
    revalidatePath("/gestao/crm");
    revalidatePath(`/gestao/crm/${id}`);
  }
  return result;
}

/** Marca como perdido com motivos mapeados (checkboxes) + observação. */
export async function markLeadLostAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("leadId") ?? "");
  const result = await runAction(async () => {
    const staff = await assertStaff();
    const reasons = formData.getAll("reasons").map(String);
    await container.crm.markLost(
      id,
      reasons,
      String(formData.get("note") ?? ""),
      staff.id,
    );
  });
  if (result.ok) {
    revalidatePath("/gestao/crm");
    revalidatePath(`/gestao/crm/${id}`);
  }
  return result;
}

/** Retomar um lead perdido/ganho: cria uma cópia (nova tentativa) e vai pra ela. */
export async function reopenLeadAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let newId: string | null = null;
  const result = await runAction(async () => {
    const staff = await assertStaff();
    const copy = await container.crm.reopenLead(
      String(formData.get("leadId") ?? ""),
      String(formData.get("reason") ?? ""),
      staff.id,
    );
    newId = copy.id;
  });
  if (!result.ok) return result;
  revalidatePath("/gestao/crm");
  redirect(`/gestao/crm/${newId}`);
}

export async function addLeadActivityAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const leadId = String(formData.get("leadId") ?? "");
  const files = formData.getAll("files");
  const result = await runAction(async () => {
    const staff = await assertStaff();
    const activity = await container.crm.addActivity(
      leadId,
      String(formData.get("type") ?? "NOTE") as LeadActivityType,
      String(formData.get("note") ?? ""),
      staff.id,
    );
    // Anexos da atividade → Document(ownerType=LEAD_ACTIVITY, ownerId=activity).
    // Categoria "Anexo" (seedada) p/ o arquivo não cair em "Sem categoria" no
    // navegador de documentos — é a única espécie deste tipo de dono.
    const attachCategory = files.length
      ? (await container.documentCategories.listForOwner("LEAD_ACTIVITY")).find(
          (c) => c.slug === "anexo",
        )
      : undefined;
    for (const file of files) {
      if (!(file instanceof File) || file.size === 0) continue;
      const body = Buffer.from(await file.arrayBuffer());
      await container.documents.attach({
        ownerType: "LEAD_ACTIVITY",
        ownerId: activity.id,
        categoryId: attachCategory?.id ?? null,
        filename: file.name,
        contentType: file.type,
        body,
      });
    }
  });
  if (result.ok) revalidatePath(`/gestao/crm/${leadId}`);
  return result;
}

export async function updateLeadNotesAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("leadId") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    await container.crm.updateNotes(id, String(formData.get("notes") ?? ""));
  });
  if (result.ok) revalidatePath(`/gestao/crm/${id}`);
  return result;
}

/** Outbound: staff cria um lead manualmente (prospecção/indicação/balcão…). */
export async function createStaffLeadAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let newId: string | null = null;
  const result = await runAction(async () => {
    const staff = await assertStaff();
    const lead = await container.crm.createStaffLead(
      {
        name: String(formData.get("name") ?? ""),
        phone: String(formData.get("phone") ?? ""),
        email: String(formData.get("email") ?? ""),
        desiredModelId: String(formData.get("desiredModelId") ?? "") || null,
        desiredVehicle: String(formData.get("desiredVehicle") ?? "") || null,
        origin: String(formData.get("origin") ?? ""),
        note: String(formData.get("note") ?? ""),
      },
      staff.id,
    );
    newId = lead.id;
  });
  if (!result.ok) return result;
  revalidatePath("/gestao/crm");
  redirect(`/gestao/crm/${newId}`);
}

/**
 * Gera (ou reusa) o link do questionário deste lead — é o que o SDR cola no
 * WhatsApp. Reusar importa: clicar de novo não invalida o link já enviado.
 */
export async function createQuestionnaireLinkAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const leadId = String(formData.get("leadId") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    await container.questionnaire.createForLead(leadId);
  });
  if (result.ok) revalidatePath(`/gestao/crm/${leadId}`);
  return result;
}

/** Sandbox: gera um lead de teste a partir de um link (valida link + funil). */
export async function createTestLeadAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const result = await runAction(async () => {
    const staff = await assertStaff();
    await container.crm.createTestLead(
      String(formData.get("campaignLinkId") ?? ""),
      staff.id,
    );
  });
  if (result.ok) revalidatePath("/gestao/crm");
  return result;
}

export async function deleteLeadAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const result = await runAction(async () => {
    await assertStaff();
    await container.crm.deleteLead(String(formData.get("leadId") ?? ""));
  });
  if (!result.ok) return result;
  revalidatePath("/gestao/crm");
  redirect("/gestao/crm");
}
