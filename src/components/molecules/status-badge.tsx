import { Badge, type BadgeProps } from "@/components/atoms/badge";
import { vehicleStatusLabel } from "@/lib/labels";

const STATUS_VARIANT: Record<string, BadgeProps["variant"]> = {
  AVAILABLE: "success",
  RENTED: "graphite",
  MAINTENANCE: "warning",
  INACTIVE: "neutral",
};

/** Vehicle status rendered as a coloured Badge with its Portuguese label. */
export function StatusBadge({ status }: { status: string }) {
  return (
    <Badge variant={STATUS_VARIANT[status] ?? "neutral"}>
      {vehicleStatusLabel(status)}
    </Badge>
  );
}
