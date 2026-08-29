"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, Loader2 } from "lucide-react";
import { Card } from "@/components/atoms/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/atoms/table";
import { StatusBadge } from "@/components/molecules/status-badge";
import type { Vehicle } from "@/core/vehicles/vehicle.entity";
import {
  fetchVehiclesPage,
  type VehicleRenter,
} from "@/app/gestao/veiculos/actions";

interface Filters {
  status?: string;
  typeSlug?: string;
  search?: string;
}

type Renters = Record<string, VehicleRenter>;

export function VehiclesInfiniteList({
  initialItems,
  initialHasMore,
  initialRenters,
  filters,
}: {
  initialItems: Vehicle[];
  initialHasMore: boolean;
  initialRenters: Renters;
  filters: Filters;
}) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [renters, setRenters] = useState<Renters>(initialRenters);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, setLoading] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const loadMore = useCallback(async () => {
    if (loading || !hasMore) return;
    setLoading(true);
    try {
      const next = page + 1;
      const res = await fetchVehiclesPage({ page: next, ...filters });
      setItems((prev) => [...prev, ...res.items]);
      setRenters((prev) => ({ ...prev, ...res.renters }));
      setPage(next);
      setHasMore(res.hasMore);
    } finally {
      setLoading(false);
    }
  }, [loading, hasMore, page, filters]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMore();
      },
      { rootMargin: "300px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [loadMore]);

  if (items.length === 0) {
    return (
      <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
        Nenhum veículo encontrado.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {/* Mobile: cards */}
      <div className="space-y-3 md:hidden">
        {items.map((v) => (
          <Link
            key={v.id}
            href={`/gestao/veiculos/${v.id}`}
            className="block rounded-lg border bg-card p-4 transition-colors hover:border-primary/40"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-medium">{v.plate}</span>
              <StatusBadge status={v.status} />
            </div>
            <p className="mt-2 text-sm font-medium">
              {v.brand.name} {v.model.name}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {v.type.name} · {v.category.name} · {v.year}
            </p>
            {renters[v.id] ? (
              <p className="mt-2 text-xs">
                <span className="text-muted-foreground">Locatário: </span>
                <span className="font-medium">{renters[v.id].name}</span>
              </p>
            ) : null}
          </Link>
        ))}
      </div>

      {/* Desktop: table */}
      <Card className="hidden overflow-hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Placa</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Veículo</TableHead>
              <TableHead>Locatário</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-12 text-right">
                <span className="sr-only">Detalhes</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((v) => {
              const href = `/gestao/veiculos/${v.id}`;
              return (
              <TableRow
                key={v.id}
                onClick={() => router.push(href)}
                className="cursor-pointer"
              >
                <TableCell className="font-mono font-medium">
                  {v.plate}
                </TableCell>
                <TableCell>
                  {v.type.name}
                  <span className="text-muted-foreground">
                    {" "}
                    · {v.category.name}
                  </span>
                </TableCell>
                <TableCell>
                  {v.brand.name} {v.model.name} · {v.year}
                </TableCell>
                <TableCell>
                  {renters[v.id] ? (
                    <Link
                      href={`/gestao/locacoes/${renters[v.id].rentalId}`}
                      onClick={(e) => e.stopPropagation()}
                      className="hover:text-primary"
                    >
                      {renters[v.id].name}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell>
                  <StatusBadge status={v.status} />
                </TableCell>
                <TableCell className="text-right">
                  <Link
                    href={href}
                    onClick={(e) => e.stopPropagation()}
                    title="Ver detalhes"
                    aria-label={`Ver detalhes de ${v.plate}`}
                    className="inline-flex text-muted-foreground hover:text-primary"
                  >
                    <Eye className="h-4 w-4" />
                  </Link>
                </TableCell>
              </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>

      {hasMore ? (
        <div
          ref={sentinelRef}
          className="flex items-center justify-center py-4 text-sm text-muted-foreground"
        >
          {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
        </div>
      ) : null}
    </div>
  );
}
