import { Badge, type BadgeProps } from "@/components/atoms/badge";
import { rentalStatusLabel } from "@/lib/labels";

const STATUS_VARIANT: Record<string, BadgeProps["variant"]> = {
  DRAFT: "neutral",
  RESERVED: "warning",
  CONTRACT_PENDING: "warning",
  SIGNED: "warning",
  AWAITING_CAUTION: "warning",
  AWAITING_DELIVERY: "warning",
  ACTIVE: "success",
  RETURNED: "graphite",
  CANCELLED: "destructive",
  WITHDRAWN: "graphite",
};

/** Rental status rendered as a coloured Badge with its Portuguese label. */
export function RentalStatusBadge({ status }: { status: string }) {
  return (
    <Badge variant={STATUS_VARIANT[status] ?? "neutral"}>
      {rentalStatusLabel(status)}
    </Badge>
  );
}
