"use client";

import { useRouter } from "next/navigation";
import { useRealtimeEvent } from "@/components/use-realtime";

interface SignatureEventPayload {
  requestId: string;
  documentId: string;
  status: string;
}

/**
 * Mantém as telas de assinatura vivas. O webhook do provedor atualiza o banco,
 * mas nada disso chega ao browser sozinho — sem isto o operador só vê a
 * assinatura depois de um F5.
 *
 * Com `requestId`, atualiza só quando o evento é daquele pedido (tela de
 * detalhe). Sem ele, atualiza a qualquer mudança (hub, seções da locação e do
 * cliente, onde a lista inteira importa).
 */
export function SignaturesLiveRefresh({ requestId }: { requestId?: string }) {
  const router = useRouter();

  useRealtimeEvent<SignatureEventPayload>("signature.updated", (payload) => {
    if (!requestId || payload.requestId === requestId) router.refresh();
  });

  return null;
}
