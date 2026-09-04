"use client";

import { useState } from "react";
import { Check, MessageSquare } from "lucide-react";
import { Button } from "@/components/atoms/button";

/**
 * Mensagem pronta para pedir ao cliente, por WhatsApp, os dados que o contrato
 * exige. A ordem espelha o formulário de cadastro, então é só ir preenchendo
 * conforme ele responde.
 */
export const CUSTOMER_DATA_REQUEST_MESSAGE = `Pra dar continuidade ao processo de locação e elaboração do contrato, preciso coletar algumas informações básicas.

Dados para o Contrato:
Nome completo:
Data de nascimento:
Nacionalidade:
Estado Civil:
Profissão:
RG:
CPF:
Nº da CNH:
Data de emissão da CNH:
Data de validade da CNH:
E-mail:
Telefone de contato:
Endereço completo (Rua, nº, complemento):
CEP:
Cidade/Estado:

PDF da CNH digital

Fico no aguardo para finalizarmos o documento. Qualquer dúvida, estou à disposição!`;

/** Copia a mensagem de coleta de dados do cliente para a área de transferência. */
export function CopyCustomerDataRequestButton({
  size = "sm",
  variant = "outline",
}: {
  size?: "sm" | "icon" | "lg" | "default";
  variant?: "outline" | "ghost" | "default";
}) {
  const [copied, setCopied] = useState(false);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(CUSTOMER_DATA_REQUEST_MESSAGE);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard bloqueado — silencioso
    }
  };

  return (
    <Button type="button" variant={variant} size={size} onClick={onCopy}>
      {copied ? (
        <>
          <Check className="mr-1 h-4 w-4" /> Copiado!
        </>
      ) : (
        <>
          <MessageSquare className="mr-1 h-4 w-4" /> Copiar como mensagem
        </>
      )}
    </Button>
  );
}
