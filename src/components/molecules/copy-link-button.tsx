"use client";

import { useState } from "react";
import { Link2, Check } from "lucide-react";
import { Button } from "@/components/atoms/button";

/**
 * Copia um link para a área de transferência. Com `path`, monta um link
 * ABSOLUTO do próprio sistema (origin atual + `path`) — usado para enviar ao
 * cliente o link do portal (ex.: a locação dele); o origin vem de
 * `window.location` para casar com o domínio real do deploy. Com `url`, copia
 * o endereço externo verbatim (ex.: a fatura do Asaas).
 */
export function CopyLinkButton({
  path,
  url,
  label = "Copiar link",
  size,
  variant = "outline",
}: {
  path?: string;
  url?: string;
  label?: string;
  size?: "sm" | "icon" | "lg" | "default";
  variant?: "outline" | "ghost" | "default";
}) {
  const [copied, setCopied] = useState(false);

  const onCopy = async () => {
    const value = url ?? `${window.location.origin}${path ?? ""}`;
    try {
      await navigator.clipboard.writeText(value);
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
          <Link2 className="mr-1 h-4 w-4" /> {label}
        </>
      )}
    </Button>
  );
}
