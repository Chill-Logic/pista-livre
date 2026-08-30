import { Badge } from "@/components/atoms/badge";
import { reimbursementStatusLabel } from "@/lib/labels";
import type { ReimbursementStatus } from "@/core/reimbursements/reimbursement.entity";

const VARIANT: Record<
  ReimbursementStatus,
  "success" | "warning" | "destructive" | "neutral"
> = {
  PENDING: "warning",
  APPROVED: "neutral",
  PAID: "success",
  REJECTED: "destructive",
  FAILED: "destructive",
};

/** Colored badge for a reimbursement request status (PT label). */
export function ReimbursementStatusBadge({
  status,
}: {
  status: ReimbursementStatus;
}) {
  return (
    <Badge variant={VARIANT[status]}>{reimbursementStatusLabel(status)}</Badge>
  );
}
