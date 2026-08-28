"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { Input } from "@/components/atoms/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/atoms/select";
import { VEHICLE_STATUSES } from "@/core/vehicles/vehicle.entity";
import { vehicleStatusLabel } from "@/lib/labels";
import type { VehicleType } from "@/core/vehicle-types/vehicle-type.entity";

const ALL = "all";

export function VehicleFilters({
  types,
  initial,
}: {
  types: VehicleType[];
  initial: { search?: string; typeSlug?: string; status?: string };
}) {
  const router = useRouter();
  const [search, setSearch] = useState(initial.search ?? "");
  const [typeSlug, setTypeSlug] = useState(initial.typeSlug || ALL);
  const [status, setStatus] = useState(initial.status || ALL);

  function apply() {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (typeSlug !== ALL) params.set("typeSlug", typeSlug);
    if (status !== ALL) params.set("status", status);
    const qs = params.toString();
    router.push(qs ? `/gestao/veiculos?${qs}` : "/gestao/veiculos");
  }

  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <Input
        placeholder="Buscar por placa, marca ou modelo…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="flex-1 min-w-48"
      />
      <Select value={typeSlug} onValueChange={setTypeSlug}>
        <SelectTrigger className="w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Todos os tipos</SelectItem>
          {types.map((t) => (
            <SelectItem key={t.id} value={t.slug}>
              {t.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={status} onValueChange={setStatus}>
        <SelectTrigger className="w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Todos os status</SelectItem>
          {VEHICLE_STATUSES.map((s) => (
            <SelectItem key={s} value={s}>
              {vehicleStatusLabel(s)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button type="submit" variant="outline">
        Filtrar
      </Button>
    </form>
  );
}
