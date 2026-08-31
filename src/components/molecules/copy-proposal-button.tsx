"use client";

import { useState } from "react";
import { Copy, Check } from "lucide-react";
import { Button } from "@/components/atoms/button";

/**
 * Converte o HTML da proposta em texto legível (para colar no WhatsApp). Omite
 * a linha de assinatura (a que começa com a razão social da empresa) — no texto
 * queremos só as condições, sem o rodapé formal.
 */
function htmlToText(html: string, omitLegalName: string): string {
  const raw = html
    .replace(/<\/(p|h[1-6]|div|tr)>/gi, "\n")
    .replace(/<\/li>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
  const legal = omitLegalName.trim().toLowerCase();
  // Numa mensagem, linha em branco entre cada item fica esquisito — quebra
  // simples e SEM linhas vazias (diferente do PDF, onde o espaçamento faz sentido).
  return raw
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !(legal && l.toLowerCase().startsWith(legal)))
    .join("\n");
}

export function CopyProposalButton({
  html,
  companyLegalName,
  size,
  variant = "outline",
}: {
  html: string;
  companyLegalName: string;
  size?: "sm" | "icon" | "lg" | "default";
  variant?: "outline" | "ghost" | "default";
}) {
  const [copied, setCopied] = useState(false);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(htmlToText(html, companyLegalName));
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
          <Copy className="mr-1 h-4 w-4" /> Copiar texto
        </>
      )}
    </Button>
  );
}
