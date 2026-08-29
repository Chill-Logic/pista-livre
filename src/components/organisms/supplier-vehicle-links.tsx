"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import { SelectField } from "@/components/molecules/select-field";
import { MoneyField } from "@/components/molecules/money-field";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { formatCurrency } from "@/lib/format";
import type { LinkWithVehicle } from "@/core/suppliers/supplier.entity";
import type { ActionState } from "@/lib/action-result";
import {
  linkVehicleAction,
  propagateAction,
  unlinkVehicleAction,
} from "@/app/gestao/fornecedores/actions";

interface VehicleOpt {
  id: string;
  label: string;
  plate: string;
}

export function SupplierVehicleLinks({
  supplierId,
  baseAmount,
  links,
  unlinked,
}: {
  supplierId: string;
  baseAmount: number;
  links: LinkWithVehicle[];
  unlinked: VehicleOpt[];
}) {
  const [linkState, linkAction, linking] = useActionState<ActionState, FormData>(
    linkVehicleAction,
    {},
  );
  const [propState, propAction, propagating] = useActionState<
    ActionState,
    FormData
  >(propagateAction, {});

  return (
    <div className="space-y-6">
      {/* Vincular veículo */}
      {unlinked.length > 0 ? (
        <ActionForm action={linkAction} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="supplierId" value={supplierId} />
          <div className="min-w-56 flex-1">
            <SelectField
              label="Vincular veículo"
              name="vehicleId"
              defaultValue={unlinked[0]?.id}
              options={unlinked.map((v) => ({
                value: v.id,
                label: `${v.label} · ${v.plate}`,
              }))}
            />
          </div>
          <div className="w-40">
            <MoneyField
              label="Valor (R$/mês)"
              name="monthlyAmount"
              defaultValue={baseAmount}
            />
          </div>
          <Button type="submit" disabled={linking}>
            {linking ? "Vinculando…" : "Vincular"}
          </Button>
          {linkState.error ? (
            <p className="w-full text-sm text-destructive">{linkState.error}</p>
          ) : null}
        </ActionForm>
      ) : (
        <p className="text-sm text-muted-foreground">
          Todos os veículos já estão vinculados.
        </p>
      )}

      {/* Vínculos + propagação */}
      {links.length > 0 ? (
        <ActionForm action={propAction} className="space-y-3">
          <input type="hidden" name="supplierId" value={supplierId} />
          <ul className="divide-y divide-border rounded-lg border">
            {links.map((l) => (
              <li key={l.id} className="flex items-center gap-3 p-3">
                <Checkbox name="vehicleIds" value={l.vehicleId} defaultChecked />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{l.vehicleLabel}</p>
                  <p className="font-mono text-xs text-muted-foreground">
                    {l.plate}
                  </p>
                </div>
                <span className="tabular-nums text-sm">
                  {formatCurrency(l.monthlyAmount)}/mês
                </span>
                <ConfirmActionButton
                  action={unlinkVehicleAction}
                  hidden={{ supplierId, vehicleId: l.vehicleId }}
                  title="Desvincular?"
                  description="Remove o vínculo deste veículo com o fornecedor."
                  confirmLabel="Desvincular"
                />
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-end gap-3">
            <div className="w-40">
              <MoneyField
                label="Propagar valor (R$/mês)"
                name="monthlyAmount"
                defaultValue={baseAmount}
              />
            </div>
            <Button type="submit" variant="outline" disabled={propagating}>
              {propagating ? "Aplicando…" : "Aplicar aos selecionados"}
            </Button>
            {propState.ok ? (
              <p className="text-sm text-success-foreground">Valores atualizados.</p>
            ) : null}
            {propState.error ? (
              <p className="text-sm text-destructive">{propState.error}</p>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            Marque os veículos e aplique o valor — deixe todos marcados para
            propagar a todos, ou escolha só alguns.
          </p>
        </ActionForm>
      ) : (
        <p className="text-sm text-muted-foreground">Nenhum veículo vinculado.</p>
      )}
    </div>
  );
}
