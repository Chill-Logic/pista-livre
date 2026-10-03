import { Badge, type BadgeProps } from "@/components/atoms/badge";
import {
  isRentalClosed,
  type RentalStatus,
} from "@/core/rentals/rental.entity";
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

/** Cor do selo de um status de locação (mesma do badge da lista). */
export function rentalStatusVariant(status: string): BadgeProps["variant"] {
  return STATUS_VARIANT[status] ?? "neutral";
}

/** Locação como opção de select: o código sozinho não diz se ela está viva. */
export interface RentalOption {
  id: string;
  code: string;
  status: string;
}

/**
 * Opções de `SelectField` para locações — código + selo de status, para o
 * operador não vincular uma cobrança a uma locação encerrada sem perceber.
 */
export function rentalSelectOptions(rentals: RentalOption[]) {
  // Abertas primeiro: numa lista com histórico, a locação que o operador quer
  // é quase sempre a viva.
  const ordered = [...rentals].sort((a, b) => {
    const ac = isRentalClosed(a.status as RentalStatus);
    const bc = isRentalClosed(b.status as RentalStatus);
    if (ac !== bc) return ac ? 1 : -1;
    return a.code.localeCompare(b.code);
  });
  return ordered.map((r) => ({
    value: r.id,
    label: r.code,
    badge: {
      label: rentalStatusLabel(r.status),
      variant: rentalStatusVariant(r.status),
    },
  }));
}

/** Rental status rendered as a coloured Badge with its Portuguese label. */
export function RentalStatusBadge({ status }: { status: string }) {
  return (
    <Badge variant={rentalStatusVariant(status)}>
      {rentalStatusLabel(status)}
    </Badge>
  );
}
