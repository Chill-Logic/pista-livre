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
import type { Customer } from "@/core/customers/customer.entity";
import { formatDateTime } from "@/lib/format";
import { fetchCustomersPage } from "@/app/gestao/clientes/actions";

interface Filters {
  search?: string;
}

export function CustomersInfiniteList({
  initialItems,
  initialHasMore,
  filters,
}: {
  initialItems: Customer[];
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
      const res = await fetchCustomersPage({ page: next, ...filters });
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
        Nenhum cliente encontrado.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {/* Mobile: cards */}
      <div className="space-y-3 md:hidden">
        {items.map((c) => (
          <Link
            key={c.id}
            href={`/gestao/clientes/${c.id}`}
            className="block rounded-lg border bg-card p-4 transition-colors hover:border-primary/40"
          >
            <p className="font-medium">{c.name}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{c.document}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {c.email} · {c.phone}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Último acesso:{" "}
              {c.lastLoginAt ? formatDateTime(c.lastLoginAt) : "nunca acessou"}
            </p>
          </Link>
        ))}
      </div>

      {/* Desktop: table */}
      <Card className="hidden overflow-hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nome</TableHead>
              <TableHead>CPF</TableHead>
              <TableHead>Contato</TableHead>
              <TableHead>Último acesso</TableHead>
              <TableHead className="w-12 text-right">
                <span className="sr-only">Detalhes</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((c) => {
              const href = `/gestao/clientes/${c.id}`;
              return (
                <TableRow
                  key={c.id}
                  onClick={() => router.push(href)}
                  className="cursor-pointer"
                >
                  <TableCell className="font-medium">{c.name}</TableCell>
                  <TableCell>{c.document}</TableCell>
                  <TableCell>
                    {c.email}
                    <span className="text-muted-foreground"> · {c.phone}</span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                    {c.lastLoginAt ? formatDateTime(c.lastLoginAt) : "nunca"}
                  </TableCell>
                  <TableCell className="text-right">
                    <Link
                      href={href}
                      onClick={(e) => e.stopPropagation()}
                      title="Ver detalhes"
                      aria-label={`Ver detalhes de ${c.name}`}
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
