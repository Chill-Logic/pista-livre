import { NotFoundError } from "@/core/shared/errors";
import type { PartnerSession } from "@/lib/api-v1";
import { partnerScope } from "../../partner-portal";

/** The partner's own contract (non-draft; drafts too when an admin previews), else 404. */
export async function ownContract(session: PartnerSession, contractId: string) {
  const { contracts } = await partnerScope(session.id, session.preview);
  const contract = contracts.find((c) => c.id === contractId);
  if (!contract) throw new NotFoundError("PartnerContract", contractId);
  return contract;
}
