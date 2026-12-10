import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requirePartnerStaff } from "../../../partners/partner-admin";
import { contractBodyHtml } from "../proposals/proposal-body";
import { versionsDto } from "../../../partners/partner-proposal-dto";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/partner-contracts/:id/send-to-signature {html?} → 201
 * {version, signatureRequestId}. "Enviar para assinatura" WITHOUT the
 * partner's review in app.parceiro (the deal was closed outside): freezes the
 * terms and the text (the living draft's, unless `html` is sent) as a version
 * accepted by the company, and opens the signature request with the partner
 * as signer (Assinaturas adds the company's signers and sends it). Only a
 * draft with every vehicle priced.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const staff = await requirePartnerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const html = await contractBodyHtml(id, body);
  const { version, signatureRequestId } = await container.partnerProposals.sendToSignature(id, html, staff.id);
  const [dto] = await versionsDto([version]);
  return NextResponse.json({ version: dto, signatureRequestId }, { status: 201 });
});
