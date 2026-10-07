"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Paperclip, Pencil, Plus, X } from "lucide-react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/atoms/dialog";
import { Input } from "@/components/atoms/input";
import { Textarea } from "@/components/atoms/textarea";
import { FormField } from "@/components/molecules/form-field";
import { InputField } from "@/components/molecules/input-field";
import { MoneyField } from "@/components/molecules/money-field";
import { SelectField } from "@/components/molecules/select-field";
import {
  CustomerCombobox,
  type CustomerOption,
} from "@/components/molecules/customer-combobox";
import { todayISOInBrasilia } from "@/core/shared/date";
import { formatCalendarDate, formatCurrency } from "@/lib/format";
import { Checkbox } from "@/components/atoms/checkbox";
import {
  DEBT_INTEREST_BASE_LABELS,
  DEBT_INTEREST_MODE_LABELS,
  DEBT_INTEREST_PERIOD_LABELS,
  DEBT_KIND_LABELS,
  DEBT_LENDER_TYPE_LABELS,
} from "@/lib/labels";
import { formatElapsed } from "@/lib/debt-view";
import {
  debtInterest,
  elapsedPeriods,
  type DebtInterestBase,
  type DebtInterestMode,
  type DebtInterestPeriod,
  type DebtKind,
  type DebtLenderType,
} from "@/core/debts/debt.entity";
import {
  createDebtAction,
  updateDebtAction,
  type DebtFormState,
} from "@/app/gestao/financeiro/debt-actions";
import { attachDocumentsAction } from "@/app/gestao/documents-actions";
import {
  FILE_ACCEPT,
  MAX_DOCUMENT_BYTES,
} from "@/core/documents/document.entity";

const MAX_MB = Math.round(MAX_DOCUMENT_BYTES / (1024 * 1024));

export interface LenderOption {
  id: string;
  name: string;
}

/** Um credor no formulário: o tipo + quem é (id da base ou nome livre). */
export interface LenderDraft {
  type: DebtLenderType;
  customerId: string;
  supplierId: string;
  userId: string;
  name: string;
}

/** Um veículo ao qual a dívida pode ser atribuída. */
export interface VehicleOption {
  id: string;
  label: string;
}

export interface DebtFormValues {
  id: string;
  lenders: LenderDraft[];
  kind: DebtKind;
  vehicleId: string | null;
  countsAsCost: boolean;
  principal: number;
  interestPercent: number | null;
  interestPeriod: DebtInterestPeriod;
  interestMode: DebtInterestMode;
  interestBase: DebtInterestBase;
  /** YYYY-MM-DD (data de calendário). */
  borrowedAt: string;
  dueDate: string | null;
  installments: number;
  notes: string | null;
}

const LENDER_TYPES: DebtLenderType[] = [
  "CUSTOMER",
  "SUPPLIER",
  "USER",
  "OTHER",
];

/** Radix não aceita item de valor vazio — "sem veículo" precisa de um código. */
const NO_VEHICLE = "__none__";

const EMPTY_LENDER: LenderDraft = {
  type: "USER",
  customerId: "",
  supplierId: "",
  userId: "",
  name: "",
};

/**
 * Registrar (ou editar) um empréstimo que a empresa TOMOU: de quem, quanto,
 * quando e com quantos % de juros.
 *
 * São N credores (um casal, dois sócios): a lista é dinâmica e o valor NÃO é
 * rateado — a dívida é uma só, estes são os nomes por trás dela. Os credores
 * também são editáveis (lançar no nome errado acontece) e trocá-los não mexe nos
 * pagamentos já lançados. Quem está escolhido hoje já vem selecionado.
 */
export function DebtFormDialog({
  customers,
  suppliers,
  staff,
  debt,
  categories,
  editTriggerLabel,
  vehicles = [],
  defaultVehicleId,
  defaultKind,
  triggerLabel,
}: {
  customers: CustomerOption[];
  suppliers: LenderOption[];
  staff: LenderOption[];
  /** Frota, para atribuir a dívida a um veículo (vazio = só da empresa). */
  vehicles?: VehicleOption[];
  /** Veículo já escolhido — o diálogo aberto a partir da tela dele. */
  defaultVehicleId?: string;
  /** Natureza já escolhida (a tela do veículo abre em Financiamento). */
  defaultKind?: DebtKind;
  /** Rótulo do gatilho ao criar (default: "Registrar dívida"). */
  triggerLabel?: string;
  /** Presente = modo edição. */
  debt?: DebtFormValues;
  /** Espécies de anexo (DEBT). Só valem ao criar — depois anexa-se na linha. */
  categories?: { id: string; name: string }[];
  /** Rótulo do gatilho na edição (default: só o lápis, para listas). */
  editTriggerLabel?: string;
}) {
  const editing = Boolean(debt);
  const [open, setOpen] = useState(false);
  const [lenders, setLenders] = useState<LenderDraft[]>(
    debt?.lenders?.length ? debt.lenders : [EMPTY_LENDER],
  );
  const [kind, setKind] = useState<DebtKind>(
    debt?.kind ?? defaultKind ?? "LOAN",
  );
  const [vehicleId, setVehicleId] = useState(
    debt?.vehicleId ?? defaultVehicleId ?? "",
  );
  const [countsAsCost, setCountsAsCost] = useState(
    debt?.countsAsCost ?? defaultKind === "FINANCING",
  );
  const [principal, setPrincipal] = useState(debt?.principal ?? 0);
  const [interest, setInterest] = useState(
    debt?.interestPercent != null ? String(debt.interestPercent) : "",
  );
  const [interestPeriod, setInterestPeriod] = useState<DebtInterestPeriod>(
    debt?.interestPeriod ?? "TOTAL",
  );
  const [interestMode, setInterestMode] = useState<DebtInterestMode>(
    debt?.interestMode ?? "SIMPLE",
  );
  const [interestBase, setInterestBase] = useState<DebtInterestBase>(
    debt?.interestBase ?? "PRINCIPAL",
  );
  const today = useState(() => todayISOInBrasilia())[0];
  // Controlado porque a prévia de juros ao mês depende dele.
  const [borrowedAt, setBorrowedAt] = useState(debt?.borrowedAt ?? today);
  // Parcelas: o plano é só total ÷ N a partir da data combinada, então o
  // formulário precisa das duas coisas juntas.
  const [dueDate, setDueDate] = useState(debt?.dueDate ?? "");
  const [installments, setInstallments] = useState(
    String(debt?.installments ?? 1),
  );
  const router = useRouter();

  const [files, setFiles] = useState<File[]>([]);
  const [attachCategory, setAttachCategory] = useState(categories?.[0]?.id ?? "");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Qual dívida já teve os anexos processados — evita o efeito reenviar os
  // arquivos a cada render enquanto o estado da action continua `ok`.
  const handledRef = useRef<string | null>(null);

  /** Altera um credor da lista no lugar (os demais seguem iguais). */
  function updateLender(index: number, patch: Partial<LenderDraft>) {
    setLenders((prev) =>
      prev.map((lender, i) => (i === index ? { ...lender, ...patch } : lender)),
    );
  }

  const [state, dispatch, pending] = useActionState<DebtFormState, FormData>(
    editing ? updateDebtAction : createDebtAction,
    {},
  );

  function resetFiles() {
    setFiles([]);
    setUploadError(null);
    handledRef.current = null;
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  // Os anexos só podem subir DEPOIS de a dívida existir (é ela o dono): a
  // action devolve o id e daqui vai um arquivo por request.
  useEffect(() => {
    if (!state.ok) return;
    const debtId = state.debtId;
    if (debtId && handledRef.current !== debtId) {
      handledRef.current = debtId;
      (async () => {
        if (files.length > 0) {
          setUploading(true);
          setUploadError(null);
          for (const file of files) {
            const fd = new FormData();
            fd.set("ownerType", "DEBT");
            fd.set("ownerId", debtId);
            fd.append("files", file);
            fd.append("categoryIds", attachCategory);
            fd.append("signable", "0");
            const res = await attachDocumentsAction({}, fd);
            if (!res.ok) {
              // A dívida JÁ foi criada: não desfazemos nada, só avisamos o que
              // faltou anexar — o staff reanexa na própria linha.
              setUploadError(
                `Empréstimo registrado, mas falhou anexar "${file.name}": ${res.error ?? "erro ao enviar"}`,
              );
              setUploading(false);
              router.refresh();
              return;
            }
          }
          setUploading(false);
        }
        setOpen(false);
        resetFiles();
        router.refresh();
      })();
      return;
    }
    setOpen(false);
    router.refresh();
    // `files`/`attachCategory` são lidos no envio; reagir a eles reenviaria os
    // anexos sem necessidade.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.ok, state.debtId, router]);

  // Prévia do que será devolvido — o % só vira decisão quando o staff vê o
  // valor em reais. Usa a MESMA conta do domínio (nada de fórmula paralela
  // divergindo da que vale), sempre a partir da data do empréstimo. Em juros
  // por período a prévia é a de HOJE: o número cresce até a quitação.
  const perPeriod = (principal * (Number(interest) || 0)) / 100;
  const previewDebt = {
    principal,
    interestPercent: Number(interest) || null,
    interestPeriod,
    interestMode,
    interestBase,
    // A prévia é do empréstimo "no papel": sem pagamentos, as duas bases dão o
    // mesmo número — a diferença aparece quando o primeiro pagamento entra.
    payments: [],
    borrowedAt: new Date(`${borrowedAt || today}T00:00:00.000Z`),
  };
  const now = new Date();
  const elapsed = elapsedPeriods(previewDebt, now);
  const interestValue = debtInterest(previewDebt, now);
  const total = principal + interestValue;

  // "6x de R$ 2.283,10, de 10/11/2026 a 10/04/2027" — o plano é só o total
  // dividido, então dá para mostrá-lo antes de salvar.
  const parcels = Math.max(1, Math.trunc(Number(installments) || 1));
  const installmentPreview = (() => {
    if (parcels <= 1) return "";
    if (!dueDate) return "Informe a data da 1ª parcela.";
    const first = new Date(`${dueDate}T00:00:00.000Z`);
    const last = new Date(first);
    last.setUTCMonth(last.getUTCMonth() + parcels - 1);
    const each = total > 0 ? formatCurrency(total / parcels) : "—";
    return `${parcels}x de ${each}, de ${formatCalendarDate(first)} a ${formatCalendarDate(last)}.`;
  })();

  // O que a projeção leria daqui: o total dividido pelo plano, até a última
  // parcela. É a mesma conta de `debtMonthlyCost`, refeita sobre o rascunho do
  // formulário — que ainda não é uma dívida salva com saldo.
  const monthlyCost = dueDate && total > 0 ? total / parcels : 0;
  const lastParcelLabel = (() => {
    if (!dueDate) return "";
    const last = new Date(`${dueDate}T00:00:00.000Z`);
    last.setUTCMonth(last.getUTCMonth() + parcels - 1);
    return formatCalendarDate(last);
  })();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (uploading) return; // não fecha no meio do upload
        setOpen(next);
        if (!next) resetFiles();
        // Fechar sem salvar descarta o rascunho: reabrir mostra o que está
        // gravado, não o que foi digitado e abandonado.
        if (!next) {
          setLenders(debt?.lenders?.length ? debt.lenders : [EMPTY_LENDER]);
          setKind(debt?.kind ?? defaultKind ?? "LOAN");
          setVehicleId(debt?.vehicleId ?? defaultVehicleId ?? "");
          setCountsAsCost(debt?.countsAsCost ?? defaultKind === "FINANCING");
          setPrincipal(debt?.principal ?? 0);
          setInterest(
            debt?.interestPercent != null ? String(debt.interestPercent) : "",
          );
          setInterestPeriod(debt?.interestPeriod ?? "TOTAL");
          setInterestMode(debt?.interestMode ?? "SIMPLE");
          setInterestBase(debt?.interestBase ?? "PRINCIPAL");
          setBorrowedAt(debt?.borrowedAt ?? today);
          setDueDate(debt?.dueDate ?? "");
          setInstallments(String(debt?.installments ?? 1));
        }
      }}
    >
      <DialogTrigger asChild>
        {editing ? (
          editTriggerLabel ? (
            <Button variant="outline">{editTriggerLabel}</Button>
          ) : (
            <Button variant="ghost" size="icon" title="Editar dívida">
              <Pencil className="h-4 w-4" />
            </Button>
          )
        ) : (
          <Button variant="outline">
            <Plus className="mr-1 h-4 w-4" />
            {triggerLabel ?? "Registrar dívida"}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editing ? "Editar dívida" : "Registrar dívida"}
          </DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Dinheiro que a Pista Livre deve — financiamento de veículo,
          empréstimo, acordo. Os pagamentos ao credor são lançados depois, um a
          um, até quitar.
        </p>

        <ActionForm action={dispatch} className="space-y-4">
          {editing ? <input type="hidden" name="id" value={debt!.id} /> : null}
          {/* Credores vão como JSON: a lista é dinâmica, então não dá para
              mapear em campos fixos do form. */}
          <input type="hidden" name="lenders" value={JSON.stringify(lenders)} />

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">
                {lenders.length > 1 ? "Quem emprestou (N pessoas)" : "Quem emprestou"}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setLenders((prev) => [...prev, EMPTY_LENDER])}
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Adicionar credor
              </Button>
            </div>

            {lenders.map((lender, index) => (
              <div
                key={index}
                className="space-y-3 rounded-md border p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    Credor {index + 1}
                  </span>
                  {lenders.length > 1 ? (
                    <button
                      type="button"
                      className="text-muted-foreground hover:text-destructive"
                      onClick={() =>
                        setLenders((prev) => prev.filter((_, i) => i !== index))
                      }
                      aria-label={`Remover credor ${index + 1}`}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>

                <SelectField
                  label="Tipo"
                  value={lender.type}
                  onValueChange={(v) =>
                    updateLender(index, {
                      // Trocar o tipo limpa quem estava escolhido no anterior.
                      ...EMPTY_LENDER,
                      type: v as DebtLenderType,
                    })
                  }
                  options={LENDER_TYPES.map((t) => ({
                    value: t,
                    label: DEBT_LENDER_TYPE_LABELS[t],
                  }))}
                />

                {lender.type === "CUSTOMER" ? (
                  <CustomerCombobox
                    label="Cliente"
                    options={customers}
                    value={lender.customerId}
                    onChange={(id) => updateLender(index, { customerId: id })}
                  />
                ) : null}

                {lender.type === "SUPPLIER" ? (
                  <SelectField
                    label="Fornecedor"
                    value={lender.supplierId || undefined}
                    onValueChange={(id) => updateLender(index, { supplierId: id })}
                    options={suppliers.map((s) => ({
                      value: s.id,
                      label: s.name,
                    }))}
                    placeholder="Selecione o fornecedor"
                  />
                ) : null}

                {lender.type === "USER" ? (
                  <SelectField
                    label="Quem da equipe"
                    value={lender.userId || undefined}
                    onValueChange={(id) => updateLender(index, { userId: id })}
                    options={staff.map((u) => ({ value: u.id, label: u.name }))}
                    placeholder="Selecione"
                  />
                ) : null}

                {lender.type === "OTHER" ? (
                  <InputField
                    label="Nome de quem emprestou"
                    required
                    maxLength={160}
                    value={lender.name}
                    onChange={(e) =>
                      updateLender(index, { name: e.target.value })
                    }
                    placeholder="Ex.: Banco X, tio do sócio, investidor"
                  />
                ) : null}
              </div>
            ))}
          </div>

          {/* Natureza e veículo são campos SEPARADOS de propósito: uma dívida
              de veículo nem sempre é financiamento (pode ser o empréstimo que
              pagou o conserto dele), e financiamento não é sempre do banco. */}
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="vehicleId" value={vehicleId} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              label="Tipo de dívida"
              value={kind}
              onValueChange={(v) => {
                const next = v as DebtKind;
                setKind(next);
                // Financiamento quase sempre é custo recorrente — a caixa vem
                // marcada, mas segue sendo decisão de quem cadastra.
                if (next === "FINANCING") setCountsAsCost(true);
              }}
              options={[
                { value: "LOAN", label: DEBT_KIND_LABELS.LOAN },
                { value: "FINANCING", label: DEBT_KIND_LABELS.FINANCING },
                { value: "OTHER", label: DEBT_KIND_LABELS.OTHER },
              ]}
            />
            <SelectField
              label="Veículo (opcional)"
              value={vehicleId || NO_VEHICLE}
              onValueChange={(v) => setVehicleId(v === NO_VEHICLE ? "" : v)}
              options={[
                { value: NO_VEHICLE, label: "Nenhum — dívida da empresa" },
                ...vehicles.map((v) => ({ value: v.id, label: v.label })),
              ]}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <MoneyField
              label="Quanto pegamos (R$)"
              name="principal"
              required
              defaultValue={debt?.principal}
              onValueChange={setPrincipal}
            />
            <FormField label="Juros (%) — opcional">
              <Input
                name="interestPercent"
                inputMode="decimal"
                placeholder="Ex.: 10"
                value={interest}
                onChange={(e) =>
                  setInterest(e.target.value.replace(",", ".").replace(/[^\d.]/g, ""))
                }
              />
            </FormField>
          </div>

          {/* Como ler o %: acréscimo único ou taxa que corre a cada mês. */}
          <input type="hidden" name="interestPeriod" value={interestPeriod} />
          <input type="hidden" name="interestMode" value={interestMode} />
          <input type="hidden" name="interestBase" value={interestBase} />
          {Number(interest) > 0 ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <SelectField
                label="Os juros são"
                value={interestPeriod}
                onValueChange={(v) => setInterestPeriod(v as DebtInterestPeriod)}
                options={[
                  {
                    value: "TOTAL",
                    label: `${DEBT_INTEREST_PERIOD_LABELS.TOTAL} (uma vez só)`,
                  },
                  {
                    value: "MONTHLY",
                    label: `${DEBT_INTEREST_PERIOD_LABELS.MONTHLY} (corre até quitar)`,
                  },
                  {
                    value: "YEARLY",
                    label: `${DEBT_INTEREST_PERIOD_LABELS.YEARLY} (corre até quitar)`,
                  },
                ]}
              />
              {/* Em TOTAL o acréscimo é único — não há o que compor nem base
                  que mude com o tempo. */}
              {interestPeriod === "TOTAL" ? null : (
                <>
                  <SelectField
                    label="Cálculo"
                    value={interestMode}
                    onValueChange={(v) => setInterestMode(v as DebtInterestMode)}
                    options={[
                      {
                        value: "SIMPLE",
                        label: `${DEBT_INTEREST_MODE_LABELS.SIMPLE} (linear)`,
                      },
                      {
                        value: "COMPOUND",
                        label: `${DEBT_INTEREST_MODE_LABELS.COMPOUND} (juros sobre juros)`,
                      },
                    ]}
                  />
                  <SelectField
                    label="Incidem sobre"
                    value={interestBase}
                    onValueChange={(v) => setInterestBase(v as DebtInterestBase)}
                    options={[
                      {
                        value: "PRINCIPAL",
                        label: `${DEBT_INTEREST_BASE_LABELS.PRINCIPAL} (não muda)`,
                      },
                      {
                        value: "OUTSTANDING",
                        label: `${DEBT_INTEREST_BASE_LABELS.OUTSTANDING} (pagar reduz)`,
                      },
                    ]}
                  />
                </>
              )}
            </div>
          ) : null}

          {principal > 0 ? (
            <p className="text-xs text-muted-foreground">
              {interestPeriod !== "TOTAL" && perPeriod > 0 ? (
                <>
                  Hoje devolveríamos <strong>{formatCurrency(total)}</strong> (
                  {formatCurrency(principal)} + {formatCurrency(interestValue)} de
                  juros em {formatElapsed(elapsed, interestPeriod)}, contados
                  desde a data do empréstimo).{" "}
                  {interestMode === "SIMPLE" ? (
                    <>
                      <strong>
                        Cresce {formatCurrency(perPeriod)}{" "}
                        {interestPeriod === "YEARLY" ? "por ano" : "por mês"}
                      </strong>{" "}
                      enquanto não for quitada, sem compor.
                    </>
                  ) : (
                    <>
                      <strong>Compostos</strong>: cada{" "}
                      {interestPeriod === "YEARLY" ? "ano" : "mês"} rende sobre o
                      saldo acumulado, então o acréscimo aumenta com o tempo.
                    </>
                  )}{" "}
                  {interestBase === "OUTSTANDING" ? (
                    <>
                      Incidem sobre o <strong>saldo devedor</strong>: cada
                      pagamento quita primeiro os juros corridos e o que sobra
                      amortiza, reduzindo o que rende daí em diante.
                    </>
                  ) : (
                    <>
                      Incidem sobre o <strong>valor emprestado</strong>: pagar um
                      pedaço abate o saldo, mas não o que rende juros.
                    </>
                  )}
                </>
              ) : (
                <>
                  Devolveremos <strong>{formatCurrency(total)}</strong>
                  {interestValue > 0
                    ? ` (${formatCurrency(principal)} + ${formatCurrency(interestValue)} de juros)`
                    : " (sem juros)"}
                  {interestValue > 0
                    ? ". Acréscimo único sobre o valor original."
                    : "."}
                </>
              )}
            </p>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InputField
              label="Quando pegamos"
              name="borrowedAt"
              type="date"
              required
              value={borrowedAt}
              onChange={(e) => setBorrowedAt(e.target.value)}
            />
            <InputField
              label={
                Number(installments) > 1
                  ? "1ª parcela em"
                  : "Combinado para pagar (opcional)"
              }
              name="dueDate"
              type="date"
              required={Number(installments) > 1}
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InputField
              label="Parcelas"
              name="installments"
              type="number"
              min={1}
              max={360}
              value={installments}
              onChange={(e) => setInstallments(e.target.value)}
            />
            {Number(installments) > 1 ? (
              <p className="self-end text-xs text-muted-foreground">
                {installmentPreview}
              </p>
            ) : (
              <p className="self-end text-xs text-muted-foreground">
                1 = à vista. Com mais de uma, a 1ª cai no dia combinado e as
                demais de mês em mês.
              </p>
            )}
          </div>

          {/* A ÚNICA coisa que decide se esta dívida pesa na projeção. Fica
              longe da natureza e do veículo de propósito: nem todo débito de
              veículo é custo recorrente da operação. */}
          <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
            <Checkbox
              name="countsAsCost"
              className="mt-0.5"
              checked={countsAsCost}
              onChange={(e) => setCountsAsCost(e.target.checked)}
            />
            <span>
              Entra no custo mensal da operação
              <span className="block text-xs text-muted-foreground">
                {countsAsCost && monthlyCost > 0 && dueDate
                  ? `Pesa ${formatCurrency(monthlyCost)}/mês na projeção${
                      lastParcelLabel ? `, até ${lastParcelLabel}` : ""
                    }${vehicleId ? " na linha deste veículo" : " no custo fixo da empresa"}.`
                  : countsAsCost && !dueDate
                    ? "Informe a data de pagamento — é ela que diz quando o dinheiro sai."
                    : "Desmarcado, o débito é registrado e cobrado normalmente, mas não aparece na projeção nem no relatório de custos."}
              </span>
            </span>
          </label>

          {!editing && categories ? (
            <FormField label="Anexos (opcional)">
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
                <p className="text-xs text-muted-foreground">
                  Contrato de mútuo, nota promissória, comprovante do dinheiro
                  entrando — o que formaliza este empréstimo.
                </p>
              </div>
            </FormField>
          ) : null}

          <FormField label="Observação (opcional)">
            <Textarea
              name="notes"
              rows={2}
              defaultValue={debt?.notes ?? ""}
              placeholder="Ex.: para a entrada da moto 3; combinado por WhatsApp"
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
                  : editing
                    ? "Salvar"
                    : "Registrar"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
