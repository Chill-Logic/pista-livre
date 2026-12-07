import type { AiDismissal } from "@/core/contracts/contract-ai-review";

/** `dismissals[{findingId, reason}]` from a request body (anything else is dropped). */
export function readDismissals(value: unknown): AiDismissal[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const findingId = typeof item?.findingId === "string" ? item.findingId : "";
    const reason = typeof item?.reason === "string" ? item.reason : "";
    return findingId && reason ? [{ findingId, reason }] : [];
  });
}
