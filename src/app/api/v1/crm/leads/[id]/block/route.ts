import { NextResponse } from "next/server";
import { runSuspicionSweep } from "@/infra/crm/suspicion-sweep";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { leadDetail } from "../../../lead-detail";
import { networkLinkedLeadIds } from "../../../lead-block";
import { readJson } from "../../../lead-write";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/crm/leads/:id/block {includeLinked?: boolean, reason?: string}
 * → {created, detail}. Blocks the IPs and browser ids this lead's public forms
 * came from (and, with includeLinked, those of the leads tied to it by the
 * same device or internet — never by phone/e-mail). The leads are NOT touched:
 * they stay as history. From then on, those visitors get a success answer on
 * the public forms and nothing is recorded. IP blocks last 90 days.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const body = await readJson(req);
  await container.crm.getLead(id); // 404
  let leadIds = [id];
  if (body.includeLinked === true) {
    leadIds = [id, ...networkLinkedLeadIds(id, await container.leadSignals.list())];
  }
  const created = await container.publicBlocks.blockLeads(leadIds, {
    sourceLeadId: id,
    reason: typeof body.reason === "string" ? body.reason.slice(0, 300) : null,
    userId: staff.id,
  });
  await runSuspicionSweep().catch((error) => console.warn("[suspicion] varredura falhou", error));
  return NextResponse.json({ created: created.length, detail: await leadDetail(id) });
});

/**
 * DELETE /api/v1/crm/leads/:id/block → detail. Lifts every active block that
 * matches this lead's IPs/browser ids (kept as history, with who lifted).
 */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  await container.crm.getLead(id); // 404
  const active = await container.publicBlocks.activeFor(await container.leadSignals.list([id]));
  await container.publicBlocks.revoke(
    active.map((b) => b.id),
    staff.id,
  );
  return NextResponse.json(await leadDetail(id));
});
