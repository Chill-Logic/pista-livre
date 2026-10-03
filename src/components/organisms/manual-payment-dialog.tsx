"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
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
import {
  CustomerCombobox,
  type CustomerOption,
} from "@/components/molecules/customer-combobox";
import { FormField } from "@/components/molecules/form-field";
import { InputField } from "@/components/molecules/input-field";
import { MoneyField } from "@/components/molecules/money-field";
import { SelectField } from "@/components/molecules/select-field";
import { Textarea } from "@/components/atoms/textarea";
import { todayISOInBrasilia } from "@/core/shared/date";
import { formatCurrency } from "@/lib/format";
import { paymentMethodLabel } from "@/lib/labels";
import {
  recordManualPaymentAction,
  type ManualPaymentState,
} from "@/app/gestao/financeiro/actions";
import { attachDocumentsAction } from "@/app/gestao/documents-actions";
import {
  FILE_ACCEPT,
  MAX_DOCUMENT_BYTES,
} from "@/core/documents/document.entity";
import { Paperclip, X } from "lucide-react";

const PURPOSES = [
  { value: "RENT", label: "Aluguel" },
  { value: "CAUTION", label: "Caução" },
  { value: "DAMAGES", label: "Avarias e danos" },
  { value: "SETTLEMENT", label: "Acerto de contas" },
  { value: "FINE", label: "Multa" },
  { value: "CLAIM", label: "Sinistro" },
  { value: "OTHER", label: "Outro" },
];
const METHODS = ["PIX", "BOLETO"] as const;
const NO_RENTAL = "none";
const MAX_MB = Math.round(MAX_DOCUMENT_BYTES / (1024 * 1024));

export interface ManualPaymentRentalOption {
  id: string;
  code: string;
}

/**
 * Registrar um pagamento que NÃO passou pelo Asaas — o caso do cliente que cai
 * direto no nosso pix. Coleta os quatro números que a cobrança precisa para
 * entrar nas métricas: quanto e quando ele DEVERIA pagar, quanto e quando
 * PAGOU. Deixar "já recebi" desmarcado lança só a obrigação (fica em aberto,
 * e a baixa vem depois).
 *
 * Serve às três telas: locação (cliente e locação fixos), ficha do cliente
 * (cliente fixo, locação opcional) e Financeiro (escolhe os dois).
 */
export function ManualPaymentDialog({
  customerId,
  customers,
  rentalId,
  rentalsByCustomer,
  categories,
  triggerLabel = "Registrar recebimento",
  triggerVariant = "outline",
}: {
  /** Cliente fixo. Omitir e passar `customers` para deixar o staff escolher. */
  customerId?: string;
  customers?: CustomerOption[];
  /** Locação fixa. Omitir para escolher entre as do cliente (ou nenhuma). */
  rentalId?: string;
  rentalsByCustomer?: Record<string, ManualPaymentRentalOption[]>;
  /** Espécies de anexo (PAYMENT). Sem elas o diálogo não oferece comprovante. */
  categories?: { id: string; name: string }[];
  triggerLabel?: string;
  triggerVariant?: "default" | "outline" | "secondary";
}) {
  const [open, setOpen] = useState(false);
  const [pickedCustomer, setPickedCustomer] = useState(customerId ?? "");
  const [pickedRental, setPickedRental] = useState(NO_RENTAL);
  const [purpose, setPurpose] = useState("RENT");
  const [settled, setSettled] = useState(true);
  const [amount, setAmount] = useState(0);
  const [paidValue, setPaidValue] = useState(0);
  const today = useState(() => todayISOInBrasilia())[0];
  const router = useRouter();

  const [files, setFiles] = useState<File[]>([]);
  const [attachCategory, setAttachCategory] = useState(
    categories?.[0]?.id ?? "",
  );
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Qual cobrança já teve os anexos processados — evita o efeito reenviar os
  // arquivos a cada render enquanto o estado da action continua `ok`.
  const handledRef = useRef<string | null>(null);

  const [state, dispatch, pending] = useActionState<
    ManualPaymentState,
    FormData
  >(recordManualPaymentAction, {});

  function reset() {
    setFiles([]);
    setUploadError(null);
    handledRef.current = null;
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  // Os anexos só podem subir DEPOIS da cobrança existir (é ela o dono). Então o
  // fluxo é: a action cria e devolve o id, e aqui mandamos um arquivo por
  // request — como no upload em lote, para nenhum passar do limite de corpo das
  // Server Actions.
  useEffect(() => {
    const paymentId = state.paymentId;
    if (!state.ok || !paymentId || handledRef.current === paymentId) return;
    handledRef.current = paymentId;

    (async () => {
      if (files.length > 0) {
        setUploading(true);
        setUploadError(null);
        for (const file of files) {
          const fd = new FormData();
          fd.set("ownerType", "PAYMENT");
          fd.set("ownerId", paymentId);
          fd.append("files", file);
          fd.append("categoryIds", attachCategory);
          fd.append("signable", "0");
          const res = await attachDocumentsAction({}, fd);
          if (!res.ok) {
            // A cobrança JÁ foi criada: não desfazemos nada, só avisamos o que
            // faltou anexar — o staff reanexa na própria cobrança.
            setUploadError(
              `Recebimento registrado, mas falhou anexar "${file.name}": ${res.error ?? "erro ao enviar"}`,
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
    // `files`/`attachCategory` são lidos no momento do envio; reagir a eles
    // reenviaria os anexos sem necessidade.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.ok, state.paymentId, router]);

  const rentals = useMemo(
    () => (pickedCustomer ? (rentalsByCustomer?.[pickedCustomer] ?? []) : []),
    [pickedCustomer, rentalsByCustomer],
  );

  const effectiveRentalId =
    rentalId ?? (pickedRental === NO_RENTAL ? "" : pickedRental);
  // Pagou menos do que devia: o resto continua sendo dívida, e a tela avisa
  // antes de salvar para ninguém registrar uma quitação que não houve.
  const shortfall = settled && paidValue > 0 ? amount - paidValue : 0;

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
        <Button variant={triggerVariant}>{triggerLabel}</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Registrar recebimento</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Para pagamentos feitos fora do Asaas (pix direto para a gente). Nada é
          emitido no Asaas — o registro fica só aqui, mas conta nas métricas de
          pagamento e inadimplência.
        </p>

        <ActionForm action={dispatch} className="space-y-4">
          <input type="hidden" name="customerId" value={pickedCustomer} />
          <input type="hidden" name="rentalId" value={effectiveRentalId} />
          <input type="hidden" name="purpose" value={purpose} />
          <input type="hidden" name="settled" value={settled ? "1" : ""} />

          {customers ? (
            <CustomerCombobox
              label="Cliente"
              options={customers}
              value={pickedCustomer}
              onChange={(id) => {
                setPickedCustomer(id);
                setPickedRental(NO_RENTAL);
              }}
            />
          ) : null}

          {!rentalId && rentalsByCustomer ? (
            <SelectField
              label="Locação (opcional)"
              value={pickedRental}
              onValueChange={setPickedRental}
              options={[
                { value: NO_RENTAL, label: "Sem locação" },
                ...rentals.map((r) => ({ value: r.id, label: r.code })),
              ]}
            />
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              label="Finalidade"
              value={purpose}
              onValueChange={setPurpose}
              options={PURPOSES}
            />
            <SelectField
              label="Forma"
              name="method"
              defaultValue="PIX"
              options={METHODS.map((m) => ({
                value: m,
                label: paymentMethodLabel(m),
              }))}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <MoneyField
              label="Quanto deveria pagar (R$)"
              name="amount"
              required
              onValueChange={(v) => {
                setAmount(v);
                setPaidValue(v);
              }}
            />
            <InputField
              label="Quando deveria pagar"
              name="dueDate"
              type="date"
              required
            />
          </div>

          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={settled}
              onChange={(e) => setSettled(e.target.checked)}
            />
            Já recebi este pagamento
          </label>

          {settled ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {/* Espelha o valor devido a cada tecla (key remonta o campo), mas
                  segue editável — pagamento parcial e pagamento com juros são
                  os dois casos que motivam este fluxo. */}
              <MoneyField
                key={amount}
                label="Quanto pagou (R$)"
                name="paidValue"
                required
                defaultValue={amount || undefined}
                onValueChange={setPaidValue}
              />
              <InputField
                label="Quando pagou"
                name="paidAt"
                type="date"
                required
                defaultValue={today}
              />
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Fica em aberto. Quando o cliente pagar, use “Dar baixa” na
              cobrança.
            </p>
          )}

          {shortfall > 0 ? (
            <p className="text-sm text-destructive">
              Pagou {formatCurrency(shortfall)} a menos — a diferença continua
              em aberto como dívida deste cliente.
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
              name="label"
              rows={2}
              placeholder="Ex.: pix direto na conta C6, comprovante no WhatsApp"
            />
          </FormField>

          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}
          {uploadError ? (
            <p className="text-sm text-destructive">{uploadError}</p>
          ) : null}

          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={pending || uploading || !pickedCustomer}
            >
              {uploading
                ? "Anexando…"
                : pending
                  ? "Registrando…"
                  : "Registrar"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
