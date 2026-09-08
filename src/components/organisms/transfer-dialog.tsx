"use client";

import { startTransition, useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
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
import { SelectField } from "@/components/molecules/select-field";
import { MoneyField } from "@/components/molecules/money-field";
import { FormField } from "@/components/molecules/form-field";
import { Textarea } from "@/components/atoms/textarea";
import { PIX_KEY_TYPES, type PixKeyType } from "@/core/reimbursements/reimbursement.entity";
import { pixKeyTypeLabel } from "@/lib/labels";
import { formatCurrency } from "@/lib/format";
import {
  createTransferAction,
  validateTransferKeyAction,
  type ValidateKeyState,
} from "@/app/gestao/financeiro/actions";
import type { ActionState } from "@/lib/action-result";

const NO_CUSTOMER = "none";

type Mode = "avulso" | "reembolso_aberto" | "reembolso_novo";

interface Destination {
  pixKey: string;
  pixKeyType: PixKeyType;
  ownerName: string | null;
}
interface OpenReimbursement {
  id: string;
  customerName: string;
  amount: number;
  ownerName: string | null;
}

/**
 * Emit a pix from the Financeiro screen. Modes: avulso, reembolso em aberto (paga
 * um pedido pendente) e novo reembolso pra um cliente (rentalId null). Destino é
 * validado (DICT) antes de "Enviar". Reembolso paga terceiro → sai sempre do
 * Inter; avulso deixa escolher (Asaas só varre pra conta própria).
 */
export function TransferDialog({
  customers,
  destinations,
  openReimbursements,
}: {
  customers: CustomerOption[];
  destinations: Destination[];
  openReimbursements: OpenReimbursement[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("avulso");
  const [sourceAccount, setSourceAccount] = useState("INTER");
  const [pixKeyType, setPixKeyType] = useState<PixKeyType>("CPF");
  const [pixKey, setPixKey] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [reimbursementId, setReimbursementId] = useState("");
  const [validatedFor, setValidatedFor] = useState<string | null>(null);
  // A saved destination picked from the "livro de destinos": locks type+key.
  const [destValue, setDestValue] = useState("");
  const locked = destValue !== "";

  const [validState, validateDispatch, validating] = useActionState<
    ValidateKeyState,
    FormData
  >(validateTransferKeyAction, {});
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    createTransferAction,
    {},
  );

  const currentKey = `${pixKeyType}:${pixKey.trim()}`;
  const isValidated = validatedFor === currentKey && !!validState.owner;
  const isReembolso = mode !== "avulso";
  // Reembolso pays a third party → always Inter; avulso lets you choose.
  const effectiveSource = isReembolso ? "INTER" : sourceAccount;
  const needsKey = mode === "avulso" || mode === "reembolso_novo";
  // Sweep rule surfaced BEFORE sending: from Asaas the destination must be one of
  // the company's own accounts (the server enforces it either way).
  const blockedBySweep =
    effectiveSource === "ASAAS" &&
    isValidated &&
    !validState.owner?.isCompanyAccount;

  const selectedReimbursement = useMemo(
    () => openReimbursements.find((r) => r.id === reimbursementId) ?? null,
    [openReimbursements, reimbursementId],
  );

  useEffect(() => {
    if (validState.ok && validState.owner) setValidatedFor(currentKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [validState]);

  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [state.ok, router]);

  const validate = () => {
    const fd = new FormData();
    fd.set("pixKey", pixKey.trim());
    fd.set("pixKeyType", pixKeyType);
    startTransition(() => validateDispatch(fd));
  };

  const pickDestination = (value: string) => {
    const [type, ...rest] = value.split("|");
    setPixKeyType(type as PixKeyType);
    setPixKey(rest.join("|"));
    setDestValue(value); // locks type+key; Limpar unlocks
    setValidatedFor(null);
  };

  const clearKey = () => {
    setDestValue("");
    setPixKey("");
    setValidatedFor(null);
  };

  const handleOpenChange = (o: boolean) => {
    setOpen(o);
    if (o) {
      // Fresh form every time it opens (React keeps this component mounted).
      setMode("avulso");
      setSourceAccount("INTER");
      setPixKeyType("CPF");
      setPixKey("");
      setCustomerId("");
      setReimbursementId("");
      setValidatedFor(null);
      setDestValue("");
    }
  };

  const canSubmit =
    mode === "reembolso_aberto"
      ? !!reimbursementId
      : mode === "reembolso_novo"
        ? isValidated && !!customerId
        : isValidated && !blockedBySweep;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline">Fazer transferência</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Fazer transferência (pix)</DialogTitle>
        </DialogHeader>

        <ActionForm action={dispatch} className="space-y-4">
          <input type="hidden" name="mode" value={mode} />
          <input type="hidden" name="pixKey" value={pixKey.trim()} />
          <input type="hidden" name="pixKeyType" value={pixKeyType} />
          <input type="hidden" name="sourceAccount" value={effectiveSource} />
          <input type="hidden" name="reimbursementId" value={reimbursementId} />
          <input
            type="hidden"
            name="customerId"
            value={customerId === NO_CUSTOMER ? "" : customerId}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              label="Tipo"
              value={mode}
              onValueChange={(v) => {
                setMode(v as Mode);
                setValidatedFor(null);
              }}
              options={[
                { value: "avulso", label: "Avulso" },
                { value: "reembolso_aberto", label: "Reembolso em aberto" },
                { value: "reembolso_novo", label: "Novo reembolso (cliente)" },
              ]}
            />
            <SelectField
              label="Forma"
              value="PIX"
              onValueChange={() => {}}
              disabled
              options={[{ value: "PIX", label: "Pix" }]}
            />
          </div>

          {/* De onde sai */}
          {mode === "avulso" ? (
            <>
              <SelectField
                label="De onde sai"
                value={sourceAccount}
                onValueChange={(v) => {
                  setSourceAccount(v);
                  setValidatedFor(null);
                }}
                options={[
                  { value: "INTER", label: "Banco Inter" },
                  { value: "ASAAS", label: "Asaas" },
                ]}
              />
              <p className="-mt-2 text-[11px] text-muted-foreground">
                {sourceAccount === "ASAAS"
                  ? "Do Asaas o pix só vai para uma conta da própria empresa (Inter/C6) — varredura, não paga terceiros."
                  : "Inter paga qualquer destino. C6 entra quando tiver integração."}
              </p>
            </>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Reembolso sai do <strong>Banco Inter</strong> (paga o cliente).
            </p>
          )}

          {/* Reembolso em aberto → seleciona o pedido */}
          {mode === "reembolso_aberto" ? (
            openReimbursements.length === 0 ? (
              <p className="rounded-md bg-secondary p-2 text-xs text-muted-foreground">
                Nenhum reembolso aguardando pagamento.
              </p>
            ) : (
              <>
                <SelectField
                  label="Reembolso em aberto"
                  value={reimbursementId}
                  onValueChange={setReimbursementId}
                  placeholder="Selecione…"
                  options={openReimbursements.map((r) => ({
                    value: r.id,
                    label: `${r.customerName} · ${formatCurrency(r.amount)}${
                      r.ownerName ? ` → ${r.ownerName}` : ""
                    }`,
                  }))}
                />
                {selectedReimbursement ? (
                  <p className="rounded-md bg-success/10 p-2 text-xs text-success-foreground">
                    Vai pagar {formatCurrency(selectedReimbursement.amount)} para{" "}
                    <strong>
                      {selectedReimbursement.ownerName ??
                        selectedReimbursement.customerName}
                    </strong>{" "}
                    (destino já validado no pedido).
                  </p>
                ) : null}
              </>
            )
          ) : null}

          {/* Cliente — obrigatório no novo reembolso; opcional no avulso */}
          {mode !== "reembolso_aberto" ? (
            <CustomerCombobox
              label={mode === "reembolso_novo" ? "Cliente" : "Cliente (opcional)"}
              options={customers}
              value={customerId === NO_CUSTOMER ? "" : customerId}
              onChange={setCustomerId}
            />
          ) : null}

          {/* Chave + validação (avulso e novo reembolso) */}
          {needsKey ? (
            <>
              {destinations.length > 0 ? (
                <SelectField
                  label="Destinos usados (opcional)"
                  value={destValue}
                  onValueChange={pickDestination}
                  placeholder="Selecionar chave salva…"
                  options={destinations.map((d) => ({
                    value: `${d.pixKeyType}|${d.pixKey}`,
                    label: `${d.ownerName ?? d.pixKey} · ${pixKeyTypeLabel(d.pixKeyType)}`,
                  }))}
                />
              ) : null}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <SelectField
                  label="Tipo da chave"
                  value={pixKeyType}
                  onValueChange={(v) => {
                    setPixKeyType(v as PixKeyType);
                    setValidatedFor(null);
                  }}
                  disabled={locked}
                  options={PIX_KEY_TYPES.map((t) => ({
                    value: t,
                    label: pixKeyTypeLabel(t),
                  }))}
                />
                <FormField label="Chave pix (destino)" htmlFor="pixKeyInput">
                  <div className="flex gap-2">
                    <input
                      id="pixKeyInput"
                      value={pixKey}
                      disabled={locked}
                      onChange={(e) => {
                        setPixKey(e.target.value);
                        setValidatedFor(null);
                      }}
                      autoComplete="off"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={validate}
                      disabled={!pixKey.trim() || validating}
                    >
                      {validating ? "Validando…" : "Validar"}
                    </Button>
                    {locked || pixKey ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={clearKey}
                      >
                        Limpar
                      </Button>
                    ) : null}
                  </div>
                </FormField>
              </div>

              {isValidated && validState.owner ? (
                <>
                  <p className="flex items-center gap-1.5 rounded-md bg-success/10 p-2 text-xs text-success-foreground">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Vai para: <strong>{validState.owner.ownerName}</strong>
                    {validState.owner.bank ? ` · ${validState.owner.bank}` : ""}
                    {validState.owner.ownerDocument
                      ? ` · ${validState.owner.ownerDocument}`
                      : ""}
                    {effectiveSource === "ASAAS" &&
                    validState.owner.isCompanyAccount
                      ? " · conta da própria empresa"
                      : ""}
                  </p>
                  {blockedBySweep ? (
                    <p className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">
                      Este destino não bate com o cadastro da empresa (Empresa →
                      dados cadastrais). Do Asaas o pix só varre para conta
                      própria — para pagar terceiros escolha o Banco Inter.
                    </p>
                  ) : null}
                </>
              ) : validState.error ? (
                <p className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">
                  {validState.error}
                </p>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  Valide a chave para confirmar o destinatário antes de enviar.
                </p>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <MoneyField label="Valor (R$)" name="amount" required />
              </div>

              <FormField label="Descrição" htmlFor="transferDesc">
                <Textarea
                  id="transferDesc"
                  name="description"
                  rows={2}
                  required
                  placeholder="Ex.: reembolso de manutenção, pagamento de fornecedor…"
                />
              </FormField>
            </>
          ) : null}

          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="submit" disabled={pending || !canSubmit}>
              {pending ? "Enviando…" : "Enviar pix"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
