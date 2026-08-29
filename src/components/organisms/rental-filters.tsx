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
import { RENTAL_STATUSES } from "@/core/rentals/rental.entity";
import { rentalStatusLabel } from "@/lib/labels";

const ALL = "all";

export function RentalFilters({
  initial,
}: {
  initial: { search?: string; status?: string };
}) {
  const router = useRouter();
  const [search, setSearch] = useState(initial.search ?? "");
  const [status, setStatus] = useState(initial.status || ALL);

  function apply() {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (status !== ALL) params.set("status", status);
    const qs = params.toString();
    router.push(qs ? `/gestao/locacoes?${qs}` : "/gestao/locacoes");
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
        placeholder="Buscar por código, cliente ou placa…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="min-w-48 flex-1"
      />
      <Select value={status} onValueChange={setStatus}>
        <SelectTrigger className="w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Todos os status</SelectItem>
          {RENTAL_STATUSES.map((s) => (
            <SelectItem key={s} value={s}>
              {rentalStatusLabel(s)}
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
