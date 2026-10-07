"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, Loader2 } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/atoms/dialog";
import { statementSourceLabel } from "@/lib/labels";
import { formatCalendarDate } from "@/lib/format";
import {
  STATEMENT_SOURCES,
  statementSourceSlug,
  type StatementSourceKind,
} from "@/core/statements/statement.entity";
import type { ExportStatementState } from "@/app/gestao/financeiro/extrato/actions";

type Action = (
  state: ExportStatementState,
  formData: FormData,
) => Promise<ExportStatementState>;

/** Dispara o download do arquivo já guardado (a rota serve os bytes). */
function download(id: string, fileName: string): void {
  const a = document.createElement("a");
  a.href = `/api/finance/exports/${id}`;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Etapa 2 da exportação: escolher QUAIS origens baixar (uma, a outra ou as
 * duas) e gerar. Cada origem vira um .xlsx próprio — é o que o padrão de nome
 * `…-extrato-<origem>-…` pede, e é assim que o contador recebe por conta.
 *
 * O período NÃO é escolhido aqui de propósito: é o mesmo filtro da tela, para
 * nunca exportar um período diferente do que foi conferido/descrito acima.
 */
export function StatementExportDialog({
  action,
  inicio,
  fim,
}: {
  action: Action;
  inicio: string;
  fim: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<StatementSourceKind[]>([
    ...STATEMENT_SOURCES,
  ]);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [files, setFiles] = useState<{ id: string; fileName: string }[]>([]);

  const toggle = (source: StatementSourceKind) => {
    setSelected((current) =>
      current.includes(source)
        ? current.filter((s) => s !== source)
        : [...current, source],
    );
  };

  const exportar = () => {
    const formData = new FormData();
    for (const source of selected) formData.append("sources", source);
    formData.set("inicio", inicio);
    formData.set("fim", fim);

    startTransition(async () => {
      const result = await action({}, formData);
      if (!result.ok) {
        setError(result.error ?? "Não foi possível exportar");
        setWarning(null);
        setFiles([]);
        return;
      }
      setError(null);
      setWarning(result.warning ?? null);
      const generated = result.files ?? [];
      setFiles(generated);
      // Dois arquivos = dois downloads; o intervalo evita o navegador
      // descartar o segundo por chegar junto com o primeiro.
      generated.forEach((file, i) => {
        setTimeout(() => download(file.id, file.fileName), i * 700);
      });
      router.refresh();
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setFiles([]);
          setError(null);
          setWarning(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <FileSpreadsheet className="mr-1 h-4 w-4" /> Exportar
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Exportar extrato</DialogTitle>
          <DialogDescription>
            Período de {formatCalendarDate(inicio)} a {formatCalendarDate(fim)}{" "}
            — o mesmo da tela. Cada origem gera uma planilha própria, que fica
            salva no sistema para baixar de novo depois.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            {STATEMENT_SOURCES.map((source) => (
              <label
                key={source}
                className="flex cursor-pointer items-center gap-2 rounded-md border p-2.5 text-sm"
              >
                <Checkbox
                  checked={selected.includes(source)}
                  onChange={() => toggle(source)}
                  name="sources"
                  value={statementSourceSlug(source)}
                />
                <span>{statementSourceLabel(source)}</span>
              </label>
            ))}
          </div>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          {warning ? (
            <p className="rounded-md border border-amber-500/40 bg-amber-500/5 p-2.5 text-xs text-amber-700 dark:text-amber-500">
              Uma origem não respondeu e ficou de fora — {warning}
            </p>
          ) : null}

          {files.length > 0 ? (
            <div className="space-y-1.5 rounded-md border border-emerald-600/30 bg-emerald-600/5 p-3">
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-500">
                Exportado e salvo no sistema:
              </p>
              {files.map((file) => (
                <a
                  key={file.id}
                  href={`/api/finance/exports/${file.id}`}
                  download={file.fileName}
                  className="flex items-center gap-1.5 break-all text-xs underline underline-offset-2"
                >
                  <Download className="h-3 w-3 shrink-0" /> {file.fileName}
                </a>
              ))}
            </div>
          ) : null}

          <div className="flex justify-end">
            <Button
              type="button"
              onClick={exportar}
              disabled={pending || selected.length === 0}
            >
              {pending ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Download className="mr-1 h-4 w-4" />
              )}
              {files.length > 0 ? "Exportar de novo" : "Exportar"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
