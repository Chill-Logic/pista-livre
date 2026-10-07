"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Paperclip, X } from "lucide-react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/atoms/dialog";
import { Textarea } from "@/components/atoms/textarea";
import { FormField } from "@/components/molecules/form-field";
import { InputField } from "@/components/molecules/input-field";
import { MoneyField } from "@/components/molecules/money-field";
import { MoneyInput } from "@/components/molecules/money-input";
import { todayISOInBrasilia } from "@/core/shared/date";
import { formatCurrency } from "@/lib/format";
import {
  addDebtPaymentAction,
  type DebtPaymentState,
} from "@/app/gestao/financeiro/debt-actions";
import { attachDocumentsAction } from "@/app/gestao/documents-actions";
import {
  FILE_ACCEPT,
  MAX_DOCUMENT_BYTES,
} from "@/core/documents/document.entity";

const MAX_MB = Math.round(MAX_DOCUMENT_BYTES / (1024 * 1024));

/**
 * Pagar um pedaço da dívida. São N por dívida (um pouco hoje, um pouco amanhã),
 * e o saldo é sempre a soma deles — por isso o diálogo mostra quanto falta e já
 * sugere esse valor, que é o caso de quitar de uma vez.
 *
 * O comprovante pode subir junto: como ele pertence ao pagamento, só dá para
 * anexar DEPOIS de o pagamento existir — a action devolve o id e daí vai um
 * arquivo por request (igual ao upload em lote, para nenhum passar do limite de
 * corpo das Server Actions).
 */
export function DebtPaymentDialog({
  debtId,
  lenderName,
  outstanding,
  categories,
  defaultAmount,
  defaultPaidAt,
  triggerLabel,
  subject,
  earlierOpenCount = 0,
}: {
  debtId: string;
  lenderName: string;
  outstanding: number;
  /** Espécies de anexo (DEBT_PAYMENT). Sem elas o diálogo não oferece anexo. */
  categories?: { id: string; name: string }[];
  /** Valor sugerido (default: quitar tudo). Sempre editável. */
  defaultAmount?: number;
  /** Data sugerida, YYYY-MM-DD (default: hoje). Sempre editável. */
  defaultPaidAt?: string;
  /** Rótulo do gatilho (default: "Registrar pagamento"). */
  triggerLabel?: string;
  /** O que está sendo pago, quando não é a dívida inteira ("Parcela 7/48"). */
  subject?: string;
  /**
   * Quantas parcelas ANTERIORES seguem em aberto. O pagamento é um lançamento
   * no livro-razão, não um carimbo numa parcela: a cascata cobre sempre da mais
   * antiga para a frente. Se há anteriores abertas, o diálogo diz isso — senão
   * quem clicou em "Pagar" na parcela 7 acharia que quitou a 7.
   */
  earlierOpenCount?: number;
}) {
  const [open, setOpen] = useState(false);
  const suggested = defaultAmount ?? outstanding;
  const [amount, setAmount] = useState(suggested);
  // A caixa libera lançar valor diferente do combinado. A DIREÇÃO da diferença
  // pré-preenche os campos (pagou a mais = multa/juros; a menos = desconto),
  // mas quem confirma é quem lança: "a mais" também pode ser amortização — que
  // abate a dívida e não é taxa —, e inferir sozinho erraria esse caso.
  const [adjusted, setAdjusted] = useState(false);
  const [surcharge, setSurcharge] = useState(0);
  const [discount, setDiscount] = useState(0);
  const today = useState(() => defaultPaidAt ?? todayISOInBrasilia())[0];
  const router = useRouter();

  const [files, setFiles] = useState<File[]>([]);
  const [attachCategory, setAttachCategory] = useState(categories?.[0]?.id ?? "");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Qual pagamento já teve os anexos processados — evita o efeito reenviar os
  // arquivos a cada render enquanto o estado da action continua `ok`.
  const handledRef = useRef<string | null>(null);

  const [state, dispatch, pending] = useActionState<DebtPaymentState, FormData>(
    addDebtPaymentAction,
    {},
  );

  function reset() {
    setAdjusted(false);
    setSurcharge(0);
    setDiscount(0);
    setFiles([]);
    setUploadError(null);
    handledRef.current = null;
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  useEffect(() => {
    const paymentId = state.debtPaymentId;
    if (!state.ok || !paymentId || handledRef.current === paymentId) return;
    handledRef.current = paymentId;

    (async () => {
      if (files.length > 0) {
        setUploading(true);
        setUploadError(null);
        for (const file of files) {
          const fd = new FormData();
          fd.set("ownerType", "DEBT_PAYMENT");
          fd.set("ownerId", paymentId);
          fd.append("files", file);
          fd.append("categoryIds", attachCategory);
          fd.append("signable", "0");
          const res = await attachDocumentsAction({}, fd);
          if (!res.ok) {
            // O pagamento JÁ foi lançado: não desfazemos nada, só avisamos o
            // que faltou anexar — o staff reanexa na própria linha.
            setUploadError(
              `Pagamento registrado, mas falhou anexar "${file.name}": ${res.error ?? "erro ao enviar"}`,
            );
            setUploading(false);
            router.refresh();
            return;
          }
        }
        setUploading(false);
      }
      setOpen(false);
      reset();
      router.refresh();
    })();
    // `files`/`attachCategory` são lidos no envio; reagir a eles reenviaria os
    // anexos sem necessidade.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.ok, state.debtPaymentId, router]);

  const diff = Math.round((amount - suggested) * 100) / 100;
  // Pré-preenchimento pela direção, refeito sempre que o valor pago muda (uma
  // edição manual dos campos sobrevive, porque ela não mexe na diferença).
  useEffect(() => {
    if (!adjusted) return;
    setSurcharge(diff > 0 ? diff : 0);
    setDiscount(diff < 0 ? -diff : 0);
  }, [adjusted, diff]);

  // O que de fato abate a dívida: a multa saiu do caixa sem amortizar nada, o
  // desconto amortiza sem ter saído. É este número que o saldo enxerga.
  const amortized =
    Math.round((amount - (adjusted ? surcharge : 0) + (adjusted ? discount : 0)) * 100) /
    100;
  const remaining = Math.round((outstanding - amortized) * 100) / 100;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (uploading) return; // não fecha no meio do upload
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          {triggerLabel ?? "Registrar pagamento"}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {subject ? `${subject} — ${lenderName}` : `Pagar ${lenderName}`}
          </DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Falta <strong>{formatCurrency(outstanding)}</strong> para quitar. Pode
          pagar em pedaços — cada lançamento abate do saldo.
        </p>
        {earlierOpenCount > 0 ? (
          <p className="text-xs text-warning-foreground">
            Há {earlierOpenCount} parcela(s) anterior(es) em aberto. O
            lançamento cobre sempre da mais antiga para a frente, então este
            valor vai quitar a mais antiga primeiro.
          </p>
        ) : null}

        <ActionForm action={dispatch} className="space-y-4">
          <input type="hidden" name="debtId" value={debtId} />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <MoneyField
              label="Quanto pagamos (R$)"
              name="amount"
              required
              defaultValue={suggested}
              onValueChange={setAmount}
            />
            <InputField
              label="Quando pagamos"
              name="paidAt"
              type="date"
              required
              defaultValue={today}
            />
          </div>

          {/* A ideia é do dono: uma caixa que libera lançar valor diferente do
              combinado, em vez de obrigar a "redondar" o pagamento. */}
          <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
            <Checkbox
              className="mt-0.5"
              checked={adjusted}
              onChange={(e) => setAdjusted(e.target.checked)}
            />
            <span>
              Pago com desconto ou juros
              <span className="block text-xs text-muted-foreground">
                Marque quando o que saiu não é o valor da parcela: multa e juros
                do atraso saem do caixa mas <strong>não abatem</strong> a dívida;
                desconto abate <strong>sem</strong> sair do caixa.
              </span>
            </span>
          </label>

          {adjusted ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Multa/juros pagos (R$)">
                <MoneyInput value={surcharge} onChange={setSurcharge} />
              </FormField>
              <FormField label="Desconto obtido (R$)">
                <MoneyInput value={discount} onChange={setDiscount} />
              </FormField>
            </div>
          ) : null}
          <input
            type="hidden"
            name="surcharge"
            value={adjusted ? surcharge.toFixed(2) : "0"}
          />
          <input
            type="hidden"
            name="discount"
            value={adjusted ? discount.toFixed(2) : "0"}
          />

          {adjusted && amortized !== amount ? (
            <p className="text-xs text-muted-foreground">
              Saem {formatCurrency(amount)} do caixa e{" "}
              <strong>{formatCurrency(amortized)}</strong> abatem a dívida
              {surcharge > 0
                ? ` — ${formatCurrency(surcharge)} foram multa/juros, que não amortizam`
                : ""}
              {discount > 0
                ? ` — ${formatCurrency(discount)} de desconto abatem sem sair do caixa`
                : ""}
              .
            </p>
          ) : null}

          {amount > 0 && remaining > 0.01 ? (
            <p className="text-xs text-muted-foreground">
              Sobra {formatCurrency(remaining)} em aberto depois deste pagamento.
            </p>
          ) : null}
          {amount > 0 && remaining <= 0.01 ? (
            <p className="text-xs text-success-foreground">
              Este pagamento quita a dívida.
            </p>
          ) : null}

          {categories ? (
            <FormField label="Comprovantes (opcional)">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Paperclip className="mr-1 h-3.5 w-3.5" />
                    Escolher arquivos
                  </Button>
                  {categories.length > 1 ? (
                    <select
                      className="h-8 rounded-md border bg-background px-2 text-xs"
                      value={attachCategory}
                      onChange={(e) => setAttachCategory(e.target.value)}
                      aria-label="Tipo do anexo"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={FILE_ACCEPT}
                  className="hidden"
                  onChange={(e) => {
                    const chosen = Array.from(e.target.files ?? []);
                    const tooBig = chosen.filter(
                      (f) => f.size > MAX_DOCUMENT_BYTES,
                    );
                    setUploadError(
                      tooBig.length
                        ? `Ignorado(s) por passar de ${MAX_MB}MB: ${tooBig
                            .map((f) => f.name)
                            .join(", ")}`
                        : null,
                    );
                    setFiles((prev) => [
                      ...prev,
                      ...chosen.filter((f) => f.size <= MAX_DOCUMENT_BYTES),
                    ]);
                    e.target.value = "";
                  }}
                />
                {files.length > 0 ? (
                  <ul className="flex flex-wrap gap-2">
                    {files.map((file, i) => (
                      <li
                        key={`${file.name}-${i}`}
                        className="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted/40 py-0.5 pl-2 pr-1 text-xs"
                      >
                        <span className="truncate" title={file.name}>
                          {file.name}
                        </span>
                        <button
                          type="button"
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() =>
                            setFiles((prev) => prev.filter((_, j) => j !== i))
                          }
                          aria-label={`Remover ${file.name}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </FormField>
          ) : null}

          <FormField label="Observação (opcional)">
            <Textarea
              name="notes"
              rows={2}
              placeholder="Ex.: pix da conta Inter; combinado de abater no aluguel"
            />
          </FormField>

          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}
          {uploadError ? (
            <p className="text-sm text-destructive">{uploadError}</p>
          ) : null}

          <div className="flex justify-end">
            <Button type="submit" disabled={pending || uploading}>
              {uploading
                ? "Anexando…"
                : pending
                  ? "Salvando…"
                  : "Registrar pagamento"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
