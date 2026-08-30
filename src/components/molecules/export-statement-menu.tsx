"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/atoms/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/atoms/select";

const FORMATS = [
  { value: "csv", label: "CSV" },
  { value: "pdf", label: "PDF" },
  { value: "xlsx", label: "Planilha (Excel)" },
] as const;

/**
 * Pick an export format and download the Asaas statement for the current period.
 * Navigates to the export route (Content-Disposition triggers the download).
 */
export function ExportStatementMenu({
  inicio,
  fim,
}: {
  inicio?: string;
  fim?: string;
}) {
  const [format, setFormat] = useState<string>("csv");

  const download = () => {
    const q = new URLSearchParams({ formato: format });
    if (inicio) q.set("inicio", inicio);
    if (fim) q.set("fim", fim);
    window.location.assign(`/api/finance/export?${q.toString()}`);
  };

  return (
    <div className="flex items-center gap-2">
      <Select value={format} onValueChange={setFormat}>
        <SelectTrigger className="h-9 w-40">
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
      <Button type="button" variant="outline" onClick={download}>
        <Download className="mr-1 h-4 w-4" /> Exportar
      </Button>
    </div>
  );
}
