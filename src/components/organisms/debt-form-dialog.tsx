"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Pencil } from "lucide-react";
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
import { formatCurrency } from "@/lib/format";
import {
  DEBT_INTEREST_PERIOD_LABELS,
  DEBT_LENDER_TYPE_LABELS,
} from "@/lib/labels";
import {
  elapsedMonths,
  type DebtInterestPeriod,
  type DebtLenderType,
} from "@/core/debts/debt.entity";
import {
  createDebtAction,
  updateDebtAction,
} from "@/app/gestao/financeiro/debt-actions";
import type { ActionState } from "@/lib/action-result";

export interface LenderOption {
  id: string;
  name: string;
}

export interface DebtFormValues {
  id: string;
  lenderType: DebtLenderType;
  lenderCustomerId: string | null;
  lenderSupplierId: string | null;
  lenderUserId: string | null;
  lenderName: string;
  principal: number;
  interestPercent: number | null;
  interestPeriod: DebtInterestPeriod;
  /** YYYY-MM-DD (data de calendário). */
  borrowedAt: string;
  dueDate: string | null;
  notes: string | null;
}

const LENDER_TYPES: DebtLenderType[] = [
  "CUSTOMER",
  "SUPPLIER",
  "USER",
  "OTHER",
];

/**
 * Registrar (ou editar) um empréstimo que a empresa TOMOU: de quem, quanto,
 * quando e com quantos % de juros.
 *
 * O credor também é editável (lançar no nome errado acontece) — trocar de credor
 * não mexe nos pagamentos já lançados, que são da mesma dívida. Quem está
 * escolhido hoje já vem selecionado.
 */
export function DebtFormDialog({
  customers,
  suppliers,
  staff,
  debt,
}: {
  customers: CustomerOption[];
  suppliers: LenderOption[];
  staff: LenderOption[];
  /** Presente = modo edição. */
  debt?: DebtFormValues;
}) {
  const editing = Boolean(debt);
  const [open, setOpen] = useState(false);
  const [lenderType, setLenderType] = useState<DebtLenderType>(
    debt?.lenderType ?? "USER",
  );
  const [customerId, setCustomerId] = useState(debt?.lenderCustomerId ?? "");
  const [principal, setPrincipal] = useState(debt?.principal ?? 0);
  const [interest, setInterest] = useState(
    debt?.interestPercent != null ? String(debt.interestPercent) : "",
  );
  const [interestPeriod, setInterestPeriod] = useState<DebtInterestPeriod>(
    debt?.interestPeriod ?? "TOTAL",
  );
  const today = useState(() => todayISOInBrasilia())[0];
  // Controlado porque a prévia de juros ao mês depende dele.
  const [borrowedAt, setBorrowedAt] = useState(debt?.borrowedAt ?? today);
  const router = useRouter();

  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    editing ? updateDebtAction : createDebtAction,
    {},
  );

  useEffect(() => {
    if (!state.ok) return;
    setOpen(false);
    router.refresh();
  }, [state.ok, router]);

  // Prévia do que será devolvido — o juros em % só vira decisão quando o staff
  // vê o valor em reais. Em "ao mês" a prévia é a de HOJE: o número cresce
  // enquanto a dívida não for quitada, e dizer isso evita a surpresa depois.
  const rate = (principal * (Number(interest) || 0)) / 100;
  const months =
    interestPeriod === "MONTHLY"
      ? elapsedMonths(new Date(`${borrowedAt}T00:00:00.000Z`), new Date())
      : 0;
  const interestValue = interestPeriod === "MONTHLY" ? rate * months : rate;
  const total = principal + interestValue;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // Fechar sem salvar descarta o rascunho: reabrir mostra o que está
        // gravado, não o que foi digitado e abandonado.
        if (!next) {
          setLenderType(debt?.lenderType ?? "USER");
          setCustomerId(debt?.lenderCustomerId ?? "");
          setPrincipal(debt?.principal ?? 0);
          setInterest(
            debt?.interestPercent != null ? String(debt.interestPercent) : "",
          );
          setInterestPeriod(debt?.interestPeriod ?? "TOTAL");
          setBorrowedAt(debt?.borrowedAt ?? today);
        }
      }}
    >
      <DialogTrigger asChild>
        {editing ? (
          <Button variant="ghost" size="icon" title="Editar dívida">
            <Pencil className="h-4 w-4" />
          </Button>
        ) : (
          <Button variant="outline">
            <Plus className="mr-1 h-4 w-4" />
            Registrar empréstimo
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editing ? "Editar empréstimo" : "Registrar empréstimo tomado"}
          </DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Dinheiro que a Pista Livre pegou emprestado. Os pagamentos ao credor
          são lançados depois, um a um, até quitar.
        </p>

        <ActionForm action={dispatch} className="space-y-4">
          {editing ? <input type="hidden" name="id" value={debt!.id} /> : null}
          <input type="hidden" name="lenderType" value={lenderType} />
          {lenderType === "CUSTOMER" ? (
            <input type="hidden" name="lenderCustomerId" value={customerId} />
          ) : null}

          <SelectField
            label="Quem emprestou"
            value={lenderType}
            onValueChange={(v) => setLenderType(v as DebtLenderType)}
            options={LENDER_TYPES.map((t) => ({
              value: t,
              label: DEBT_LENDER_TYPE_LABELS[t],
            }))}
          />

          {lenderType === "CUSTOMER" ? (
            <CustomerCombobox
              label="Cliente"
              options={customers}
              value={customerId}
              onChange={setCustomerId}
            />
          ) : null}

          {lenderType === "SUPPLIER" ? (
            <SelectField
              label="Fornecedor"
              name="lenderSupplierId"
              options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
              defaultValue={debt?.lenderSupplierId ?? undefined}
              placeholder="Selecione o fornecedor"
            />
          ) : null}

          {lenderType === "USER" ? (
            <SelectField
              label="Quem da equipe"
              name="lenderUserId"
              options={staff.map((u) => ({ value: u.id, label: u.name }))}
              defaultValue={debt?.lenderUserId ?? undefined}
              placeholder="Selecione"
            />
          ) : null}

          {lenderType === "OTHER" ? (
            <InputField
              label="Nome de quem emprestou"
              name="lenderName"
              required
              maxLength={160}
              defaultValue={debt?.lenderName ?? ""}
              placeholder="Ex.: Banco X, tio do sócio, investidor"
            />
          ) : null}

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
          {Number(interest) > 0 ? (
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
              ]}
            />
          ) : null}

          {principal > 0 ? (
            <p className="text-xs text-muted-foreground">
              {interestPeriod === "MONTHLY" && rate > 0 ? (
                <>
                  Hoje devolveríamos <strong>{formatCurrency(total)}</strong> (
                  {formatCurrency(principal)} + {formatCurrency(interestValue)} de
                  juros em {months.toFixed(1).replace(".", ",")} mês(es)).{" "}
                  <strong>Cresce {formatCurrency(rate)} por mês</strong> enquanto
                  não for quitada — juros simples sobre o valor original, sem
                  compor.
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
              label="Combinado para quitar (opcional)"
              name="dueDate"
              type="date"
              defaultValue={debt?.dueDate ?? ""}
            />
          </div>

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

          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Salvando…" : editing ? "Salvar" : "Registrar"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
