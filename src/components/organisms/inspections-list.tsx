"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye } from "lucide-react";
import { Card } from "@/components/atoms/card";
import { Badge } from "@/components/atoms/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/atoms/table";

/** Presentational row — all labels are resolved on the server. */
export interface InspectionRow {
  id: string;
  href: string;
  plate: string;
  vehicleLabel: string;
  typeLabel: string;
  attachments: number;
  who: string;
  /** "Locação LOC-…" for an in-rental inspection, "Avulsa" otherwise. */
  origin: string;
  originInRental: boolean;
  dateLabel: string;
}

export function InspectionsList({ items }: { items: InspectionRow[] }) {
  const router = useRouter();

  return (
    <div className="space-y-4">
      {/* Mobile: cards */}
      <div className="space-y-3 md:hidden">
        {items.map((i) => (
          <Link
            key={i.id}
            href={i.href}
            className="block rounded-lg border bg-card p-4 transition-colors hover:border-primary/40"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{i.vehicleLabel}</span>
              <Badge variant="neutral">{i.typeLabel}</Badge>
            </div>
            <p className="mt-1 font-mono text-sm text-muted-foreground">
              {i.plate}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1">
              <Badge variant={i.originInRental ? "success" : "neutral"}>
                {i.origin}
              </Badge>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {i.who} · {i.attachments} anexo{i.attachments === 1 ? "" : "s"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{i.dateLabel}</p>
          </Link>
        ))}
      </div>

      {/* Desktop: table */}
      <Card className="hidden overflow-hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Veículo</TableHead>
              <TableHead>Placa</TableHead>
              <TableHead>Origem</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead className="text-center">Anexos</TableHead>
              <TableHead>Quem fez</TableHead>
              <TableHead>Data</TableHead>
              <TableHead className="w-12 text-right">
                <span className="sr-only">Detalhes</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((i) => (
              <TableRow
                key={i.id}
                onClick={() => router.push(i.href)}
                className="cursor-pointer"
              >
                <TableCell className="font-medium">{i.vehicleLabel}</TableCell>
                <TableCell className="font-mono">{i.plate}</TableCell>
                <TableCell>
                  <Badge variant={i.originInRental ? "success" : "neutral"}>
                    {i.origin}
                  </Badge>
                </TableCell>
                <TableCell>
                  <Badge variant="neutral">{i.typeLabel}</Badge>
                </TableCell>
                <TableCell className="text-center">{i.attachments}</TableCell>
                <TableCell className="text-sm">{i.who}</TableCell>
                <TableCell className="whitespace-nowrap text-sm">
                  {i.dateLabel}
                </TableCell>
                <TableCell className="text-right">
                  <Link
                    href={i.href}
                    onClick={(e) => e.stopPropagation()}
                    title="Ver detalhes"
                    aria-label={`Ver vistoria de ${i.plate}`}
                    className="inline-flex text-muted-foreground hover:text-primary"
                  >
                    <Eye className="h-4 w-4" />
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
