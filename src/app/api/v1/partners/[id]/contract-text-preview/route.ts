import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { partnerContractSchema } from "@/core/partners/partner.dto";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requirePartnerStaff } from "../../partner-admin";

export const OPTIONS = preflight;

/** The form's names for what's missing ("Required" says nothing). */
const FIELD: Record<string, string> = {
  type: "Tipo do contrato",
  startDate: "Início",
  payoutFrequency: "Recorrência do repasse",
  payoutDay: "Dia do repasse",
  payoutWeekday: "Dia da semana do repasse",
  fixedPayout: "Repasse por veículo",
  sharePercent: "Percentual do parceiro",
  contributionType: "Aporte",
  contributionAmount: "Valor do aporte",
  costs: "Quem paga cada despesa",
};
type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/partners/:id/contract-text-preview {the same body as POST
 * …/contracts} → `{ html, missing }`: the contract's base text for terms not
 * saved yet ("Novo contrato" › aba Contrato). Incomplete terms are expected
 * while the form is filled: then `html` is null and `missing` says what's left
 * (200, not an error). Saves nothing.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const body = await readJsonBody(req);
  const parsed = partnerContractSchema.safeParse({ ...body, status: "DRAFT" });
  if (!parsed.success) {
    return NextResponse.json({ html: null, missing: [
        ...new Set(
          parsed.error.issues.map((i) => {
            const field = FIELD[String(i.path[0] ?? "")];
            return field && i.message === "Required" ? field : i.message;
          }),
        ),
      ] });
  }
  const html = await container.partnerDocuments.draftFromTerms(id, parsed.data);
  return NextResponse.json({ html, missing: [] });
});
