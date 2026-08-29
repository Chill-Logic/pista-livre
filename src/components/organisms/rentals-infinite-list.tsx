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
import { RentalStatusBadge } from "@/components/molecules/rental-status-badge";
import { formatCurrency, formatCalendarDate } from "@/lib/format";
import { ratePeriodSuffix } from "@/lib/labels";
import type { Rental } from "@/core/rentals/rental.entity";
import { fetchRentalsPage } from "@/app/gestao/locacoes/actions";

interface Filters {
  status?: string;
  search?: string;
}

function fmt(date: Date): string {
  return formatCalendarDate(date);
}

function periodLabel(r: Rental): string {
  return r.endDate
    ? `${fmt(r.startDate)} – ${fmt(r.endDate)}`
    : `${fmt(r.startDate)} · em aberto`;
}

function priceLabel(r: Rental): string {
  return `${formatCurrency(r.rate)} /${ratePeriodSuffix(r.ratePeriod)}`;
}

export function RentalsInfiniteList({
  initialItems,
  initialHasMore,
  filters,
}: {
  initialItems: Rental[];
  initialHasMore: boolean;
  filters: Filters;
}) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, setLoading] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const loadMore = useCallback(async () => {
    if (loading || !hasMore) return;
    setLoading(true);
    try {
      const next = page + 1;
      const res = await fetchRentalsPage({ page: next, ...filters });
      setItems((prev) => [...prev, ...res.items]);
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
        Nenhuma locação encontrada.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {/* Mobile: cards */}
      <div className="space-y-3 md:hidden">
        {items.map((r) => (
          <Link
            key={r.id}
            href={`/gestao/locacoes/${r.id}`}
            className="block rounded-lg border bg-card p-4 transition-colors hover:border-primary/40"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-medium">{r.code}</span>
              <RentalStatusBadge status={r.status} />
            </div>
            <p className="mt-2 text-sm font-medium">{r.customer.name}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {r.vehicle.brand} {r.vehicle.model} · {r.vehicle.plate}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              {periodLabel(r)}
            </p>
            <p className="mt-2 text-sm font-semibold text-primary">
              {priceLabel(r)}
            </p>
          </Link>
        ))}
      </div>

      {/* Desktop: table */}
      <Card className="hidden overflow-hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Código</TableHead>
              <TableHead>Cliente</TableHead>
              <TableHead>Veículo</TableHead>
              <TableHead>Período</TableHead>
              <TableHead>Valor</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-12 text-right">
                <span className="sr-only">Detalhes</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((r) => {
              const href = `/gestao/locacoes/${r.id}`;
              return (
                <TableRow
                  key={r.id}
                  onClick={() => router.push(href)}
                  className="cursor-pointer"
                >
                  <TableCell className="font-mono font-medium">
                    {r.code}
                  </TableCell>
                  <TableCell>{r.customer.name}</TableCell>
                  <TableCell>
                    {r.vehicle.brand} {r.vehicle.model}
                    <span className="text-muted-foreground">
                      {" "}
                      · {r.vehicle.plate}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm">
                    {periodLabel(r)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {priceLabel(r)}
                  </TableCell>
                  <TableCell>
                    <RentalStatusBadge status={r.status} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Link
                      href={href}
                      onClick={(e) => e.stopPropagation()}
                      title="Ver detalhes"
                      aria-label={`Ver detalhes de ${r.code}`}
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
