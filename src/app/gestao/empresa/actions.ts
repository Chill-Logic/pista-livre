"use server";

import { revalidatePath } from "next/cache";
import { container } from "@/infra/container";
import { assertStaff } from "@/lib/staff-auth";
import { runAction, type ActionState } from "@/lib/action-result";
import type { UpdateCompanyInput } from "@/core/companies/company.entity";

function nullable(v: FormDataEntryValue | null): string | null {
  const s = String(v ?? "").trim();
  return s || null;
}

export async function updateCompanyAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("companyId") ?? "");
  const input: UpdateCompanyInput = {
    document: String(formData.get("document") ?? ""),
    legalName: String(formData.get("legalName") ?? ""),
    tradeName: String(formData.get("tradeName") ?? ""),
    representative: nullable(formData.get("representative")),
    email: nullable(formData.get("email")),
    phone: nullable(formData.get("phone")),
    addressLine: nullable(formData.get("addressLine")),
    addressNumber: nullable(formData.get("addressNumber")),
    neighborhood: nullable(formData.get("neighborhood")),
    complement: nullable(formData.get("complement")),
    city: nullable(formData.get("city")),
    state: nullable(formData.get("state")),
    zip: nullable(formData.get("zip")),
  };

  const result = await runAction(async () => {
    await assertStaff();
    await container.company.update(id, input);
  });

  if (result.ok) revalidatePath("/gestao/empresa");
  return result;
}

export async function saveIntegrationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const provider = String(formData.get("provider") ?? "");
  const active = formData.get("active") != null;

  const result = await runAction(async () => {
    await assertStaff();
    // Fields arrive as field_<key>. Blank secret fields are ignored downstream
    // (keep the stored value) — see IntegrationService.save.
    const values: Record<string, string> = {};
    for (const [key, value] of formData.entries()) {
      if (key.startsWith("field_")) values[key.slice(6)] = String(value);
    }
    await container.integrations.save(provider, values, active);
  });

  if (result.ok) revalidatePath("/gestao/empresa");
  return result;
}
