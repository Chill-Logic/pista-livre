"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { CreatableCombobox } from "@/components/molecules/creatable-combobox";
import { RATE_PERIODS, type Vehicle } from "@/core/vehicles/vehicle.entity";
import { ratePeriodLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";
import type { Category } from "@/core/categories/category.entity";
import type { VehicleType } from "@/core/vehicle-types/vehicle-type.entity";
import type { Brand } from "@/core/brands/brand.entity";
import type { Model } from "@/core/models/model.entity";

type VehicleAction = (
  prev: ActionState,
  formData: FormData,
) => Promise<ActionState>;

export function VehicleForm({
  types,
  categories,
  brands,
  models,
  years,
  action,
  vehicle,
  submitLabel = "Cadastrar veículo",
}: {
  types: VehicleType[];
  categories: Category[];
  brands: Brand[];
  models: Model[];
  years: number[];
  action: VehicleAction;
  vehicle?: Vehicle;
  submitLabel?: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );

  const [typeSlug, setTypeSlug] = useState(
    vehicle?.type.slug ?? types[0]?.slug ?? "",
  );
  const typeCategories = useMemo(
    () => categories.filter((c) => c.type.slug === typeSlug),
    [categories, typeSlug],
  );
  const [categoryId, setCategoryId] = useState(
    vehicle?.category.id ?? typeCategories[0]?.id ?? "",
  );

  function onTypeChange(slug: string) {
    setTypeSlug(slug);
    setCategoryId(categories.find((c) => c.type.slug === slug)?.id ?? "");
  }

  const [brand, setBrand] = useState(vehicle?.brand.name ?? "");
  const [model, setModel] = useState(vehicle?.model.name ?? "");
  const [year, setYear] = useState(
    String(vehicle?.year ?? new Date().getFullYear()),
  );

  const brandOptions = useMemo(() => brands.map((b) => b.name), [brands]);
  const modelOptions = useMemo(
    () =>
      models
        .filter((m) => m.brand.name.toLowerCase() === brand.toLowerCase())
        .map((m) => m.name),
    [models, brand],
  );
  const yearOptions = useMemo(() => years.map(String), [years]);

  function onBrandChange(v: string) {
    setBrand(v);
    setModel("");
  }

  return (
    <Card>
      <CardContent className="pt-6">
        <form action={formAction} className="space-y-4">
          {vehicle ? (
            <input type="hidden" name="vehicleId" value={vehicle.id} />
          ) : null}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <InputField
              label="Placa"
              name="plate"
              required
              defaultValue={vehicle?.plate}
              placeholder="ABC1D23"
            />
            <SelectField
              label="Tipo"
              value={typeSlug}
              onValueChange={onTypeChange}
              options={types.map((t) => ({ value: t.slug, label: t.name }))}
            />
            <SelectField
              label="Categoria"
              name="categoryId"
              value={categoryId}
              onValueChange={setCategoryId}
              placeholder="Selecione"
              options={typeCategories.map((c) => ({
                value: c.id,
                label: c.name,
              }))}
            />
            <CreatableCombobox
              label="Marca"
              name="brand"
              value={brand}
              onChange={onBrandChange}
              options={brandOptions}
              placeholder="Marca"
            />
            <CreatableCombobox
              label="Modelo"
              name="model"
              value={model}
              onChange={setModel}
              options={modelOptions}
              placeholder="Modelo"
            />
            <CreatableCombobox
              label="Ano"
              name="year"
              value={year}
              onChange={setYear}
              options={yearOptions}
              placeholder="Ano"
              searchPlaceholder="Buscar ou digitar ano…"
              numeric
            />
            <InputField
              label="Cor"
              name="color"
              defaultValue={vehicle?.color ?? undefined}
              placeholder="Prata"
            />
            <InputField
              label="Quilometragem (km)"
              name="mileage"
              type="number"
              min={0}
              defaultValue={vehicle?.mileage ?? 0}
            />
            <InputField
              label="Chassi (17 caracteres)"
              name="chassis"
              required
              minLength={17}
              maxLength={17}
              defaultValue={vehicle?.chassis}
              placeholder="9BWZZZ377VT004251"
            />
            <InputField
              label="Renavam"
              name="renavam"
              required
              inputMode="numeric"
              defaultValue={vehicle?.renavam}
              placeholder="12345678901"
            />
            <InputField
              label="Valor da tarifa (R$)"
              name="rate"
              type="number"
              step="0.01"
              min={0}
              required
              defaultValue={vehicle?.rate}
              placeholder="150.00"
            />
            <SelectField
              label="Período da tarifa"
              name="ratePeriod"
              defaultValue={vehicle?.ratePeriod ?? "DAILY"}
              options={RATE_PERIODS.map((p) => ({
                value: p,
                label: ratePeriodLabel(p),
              }))}
            />
          </div>

          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button asChild type="button" variant="outline">
              <Link href={vehicle ? `/gestao/veiculos/${vehicle.id}` : "/gestao/veiculos"}>
                Cancelar
              </Link>
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Salvando…" : submitLabel}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
