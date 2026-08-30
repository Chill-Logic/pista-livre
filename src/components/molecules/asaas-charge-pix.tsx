"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { cn } from "@/lib/utils";
import type { PixQrCode } from "@/core/ports/payment-read.port";

/**
 * Inline pix QR + copy-and-paste code for an open charge. Detects expiry live
 * (the QR can lapse while the screen is open): once expired, the code is blurred
 * and a "Regerar" button re-fetches a fresh QR from Asaas.
 */
export function AsaasChargePix({ pix }: { pix: PixQrCode }) {
  const [copied, setCopied] = useState(false);
  const [expired, setExpired] = useState(false);
  const router = useRouter();

  useEffect(() => {
    if (!pix.expirationDate) return;
    const at = new Date(pix.expirationDate).getTime();
    const check = () => setExpired(Date.now() >= at);
    check();
    const timer = setInterval(check, 30_000);
    return () => clearInterval(timer);
  }, [pix.expirationDate]);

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
    <div className="relative mt-3 rounded-md border bg-muted/30 p-3">
      <div
        className={cn(
          "flex flex-col items-center gap-3 sm:flex-row sm:items-start",
          expired && "pointer-events-none select-none blur-sm",
        )}
      >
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
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={copy}
            disabled={expired}
          >
            {copied ? "Copiado!" : "Copiar código Pix"}
          </Button>
        </div>
      </div>

      {expired ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-md bg-background/70">
          <span className="text-sm font-medium">Pix expirado</span>
          <Button type="button" size="sm" onClick={() => router.refresh()}>
            Regerar
          </Button>
        </div>
      ) : null}
    </div>
  );
}
