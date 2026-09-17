import { Badge, type BadgeProps } from "@/components/atoms/badge";
import {
  signatureRequestStatusLabel,
  signatureSignerStatusLabel,
} from "@/lib/labels";

const STATUS_VARIANT: Record<string, BadgeProps["variant"]> = {
  DRAFT: "neutral",
  SENT: "warning",
  SIGNED: "success",
  REFUSED: "destructive",
  CANCELED: "graphite",
};

/** Status do pedido de assinatura como Badge com o rótulo em português. */
export function SignatureStatusBadge({ status }: { status: string }) {
  return (
    <Badge variant={STATUS_VARIANT[status] ?? "neutral"}>
      {signatureRequestStatusLabel(status)}
    </Badge>
  );
}

const SIGNER_VARIANT: Record<string, BadgeProps["variant"]> = {
  PENDING: "neutral",
  SIGNED: "success",
  REFUSED: "destructive",
};

export function SignerStatusBadge({ status }: { status: string }) {
  return (
    <Badge variant={SIGNER_VARIANT[status] ?? "neutral"}>
      {signatureSignerStatusLabel(status)}
    </Badge>
  );
}
