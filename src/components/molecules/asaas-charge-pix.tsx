"use client";

import { useState } from "react";
import { Button } from "@/components/atoms/button";
import type { PixQrCode } from "@/core/ports/payment-read.port";

/** Inline pix QR + copy-and-paste code for an open charge. */
export function AsaasChargePix({ pix }: { pix: PixQrCode }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pix.payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable — the code stays visible to copy manually.
    }
  };

  return (
    <div className="mt-3 flex flex-col items-center gap-3 rounded-md border bg-muted/30 p-3 sm:flex-row sm:items-start">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`data:image/png;base64,${pix.encodedImage}`}
        alt="QR Code Pix"
        className="h-40 w-40 shrink-0 rounded bg-white p-1"
      />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-xs text-muted-foreground">
          Aponte a câmera do celular ou copie o código Pix:
        </p>
        <p className="break-all rounded bg-background p-2 font-mono text-xs">
          {pix.payload}
        </p>
        <Button type="button" size="sm" variant="outline" onClick={copy}>
          {copied ? "Copiado!" : "Copiar código Pix"}
        </Button>
      </div>
    </div>
  );
}
