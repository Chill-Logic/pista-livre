"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { Input } from "@/components/atoms/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/atoms/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/atoms/dialog";

const SOURCES = [
  { value: "consolidado", label: "Consolidado (gerencial)" },
  { value: "asaas", label: "Asaas" },
  { value: "inter", label: "Banco Inter" },
] as const;

const FORMATS = [
  { value: "csv", label: "CSV" },
  { value: "pdf", label: "PDF" },
  { value: "xlsx", label: "Excel (.xlsx)" },
] as const;

/**
 * One "Exportar extrato" entry point: pick the source (Consolidado / Asaas /
 * Inter), the period and — for Asaas/Consolidado — the format. Inter always
 * returns the bank's OFFICIAL PDF (per-account, reconciles for the accountant).
 */
export function ExportStatementDialog({
  inicio,
  fim,
}: {
  inicio: string;
  fim: string;
}) {
  const [open, setOpen] = useState(false);
  const [fonte, setFonte] = useState<string>("consolidado");
  const [formato, setFormato] = useState<string>("csv");
  const [de, setDe] = useState(inicio);
  const [ate, setAte] = useState(fim);

  const isInter = fonte === "inter";
  const isConsolidado = fonte === "consolidado";

  const exportar = () => {
    const q = new URLSearchParams({ fonte, inicio: de, fim: ate });
    if (!isInter) q.set("formato", formato);
    window.location.assign(`/api/finance/export?${q.toString()}`);
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Download className="mr-1 h-4 w-4" /> Exportar extrato
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Exportar extrato</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">De onde</span>
            <Select value={fonte} onValueChange={setFonte}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SOURCES.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {isConsolidado ? (
              <p className="text-[11px] text-muted-foreground">
                Visão gerencial (Asaas + Inter juntos, com transferências
                internas marcadas). <strong>Não é documento contábil</strong> —
                para o contador, exporte por conta.
              </p>
            ) : null}
            {isInter ? (
              <p className="text-[11px] text-muted-foreground">
                PDF <strong>oficial do banco</strong> — reconcilia por conta
                (ideal pro contador).
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1.5 text-sm">
              <span className="text-xs text-muted-foreground">Início</span>
              <Input
                type="date"
                value={de}
                onChange={(e) => setDe(e.target.value)}
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="text-xs text-muted-foreground">Fim</span>
              <Input
                type="date"
                value={ate}
                onChange={(e) => setAte(e.target.value)}
              />
            </label>
          </div>

          {!isInter ? (
            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground">Formato</span>
              <Select value={formato} onValueChange={setFormato}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FORMATS.map((f) => (
                    <SelectItem key={f.value} value={f.value}>
                      {f.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="flex justify-end pt-1">
            <Button type="button" onClick={exportar} disabled={!de || !ate}>
              <Download className="mr-1 h-4 w-4" /> Exportar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
