"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { SelectField } from "@/components/molecules/select-field";
import { MoneyField } from "@/components/molecules/money-field";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import type { LinkWithSupplier } from "@/core/suppliers/supplier.entity";
import type { ActionState } from "@/lib/action-result";
import {
  linkVehicleAction,
  unlinkVehicleAction,
} from "@/app/gestao/fornecedores/actions";

interface SupplierOpt {
  id: string;
  name: string;
  base: number;
}

function LinkRow({
  vehicleId,
  link,
}: {
  vehicleId: string;
  link: LinkWithSupplier;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    linkVehicleAction,
    {},
  );
  return (
    <li className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
      <ActionForm action={action} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="supplierId" value={link.supplierId} />
        <input type="hidden" name="vehicleId" value={vehicleId} />
        <span className="min-w-40 flex-1 pb-2 text-sm font-medium">
          {link.supplierName}
        </span>
        <div className="w-36">
          <MoneyField
            label="Valor (R$/mês)"
            name="monthlyAmount"
            defaultValue={link.monthlyAmount}
          />
        </div>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "…" : "Salvar"}
        </Button>
        <ConfirmActionButton
          action={unlinkVehicleAction}
          hidden={{ supplierId: link.supplierId, vehicleId }}
          title="Desvincular fornecedor?"
          confirmLabel="Desvincular"
        />
        {state.error ? (
          <p className="w-full text-sm text-destructive">{state.error}</p>
        ) : null}
      </ActionForm>
    </li>
  );
}

export function VehicleSuppliers({
  vehicleId,
  links,
  available,
}: {
  vehicleId: string;
  links: LinkWithSupplier[];
  available: SupplierOpt[];
}) {
  const [addState, addAction, adding] = useActionState<ActionState, FormData>(
    linkVehicleAction,
    {},
  );

  return (
    <div className="space-y-4">
      {links.length > 0 ? (
        <ul className="space-y-2">
          {links.map((l) => (
            <LinkRow key={l.id} vehicleId={vehicleId} link={l} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          Nenhum fornecedor vinculado.
        </p>
      )}

      {available.length > 0 ? (
        <ActionForm
          action={addAction}
          className="flex flex-wrap items-end gap-3 rounded-lg border border-dashed p-3"
        >
          <input type="hidden" name="vehicleId" value={vehicleId} />
          <div className="min-w-52 flex-1">
            <SelectField
              label="Vincular fornecedor"
              name="supplierId"
              defaultValue={available[0]?.id}
              options={available.map((s) => ({ value: s.id, label: s.name }))}
            />
          </div>
          <div className="w-36">
            <MoneyField label="Valor (R$/mês)" name="monthlyAmount" />
          </div>
          <Button type="submit" size="sm" disabled={adding}>
            {adding ? "Vinculando…" : "Vincular"}
          </Button>
          {addState.error ? (
            <p className="w-full text-sm text-destructive">{addState.error}</p>
          ) : null}
        </ActionForm>
      ) : (
        <p className="text-xs text-muted-foreground">
          Cadastre fornecedores de veículo em Fornecedores para vinculá-los.
        </p>
      )}
    </div>
  );
}
