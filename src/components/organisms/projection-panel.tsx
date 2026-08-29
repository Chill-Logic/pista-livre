"use client";

import { useState } from "react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Button } from "@/components/atoms/button";
import { formatCurrency } from "@/lib/format";

const HORIZONS = [3, 6, 12, 24];

/**
 * Forward projection: "if it keeps going like this (active rentals paying on
 * time, current maintenance pace), in N months you'll bill/profit X". Computed
 * client-side from the monthly run-rates so the horizon is instant to change.
 */
export function ProjectionPanel({
  monthlyRevenue,
  monthlyMaintenance,
}: {
  monthlyRevenue: number;
  monthlyMaintenance: number;
}) {
  const [months, setMonths] = useState(12);

  const revenue = monthlyRevenue * months;
  const maintenance = monthlyMaintenance * months;
  const profit = revenue - months * monthlyMaintenance;

  return (
    <Card>
      <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Projeção</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Se seguir assim — locações ativas pagando em dia e o ritmo atual de
            manutenção.
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          {HORIZONS.map((h) => (
            <Button
              key={h}
              type="button"
              size="sm"
              variant={h === months ? "default" : "outline"}
              onClick={() => setMonths(h)}
            >
              {h}m
            </Button>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-lg border bg-card p-4">
            <p className="text-xs text-muted-foreground">
              Faturamento projetado
            </p>
            <p className="mt-1 text-2xl font-bold text-primary">
              {formatCurrency(revenue)}
            </p>
          </div>
          <div className="rounded-lg border bg-card p-4">
            <p className="text-xs text-muted-foreground">
              Custo de manutenção (est.)
            </p>
            <p className="mt-1 text-2xl font-bold">
              {formatCurrency(maintenance)}
            </p>
          </div>
          <div className="rounded-lg border bg-card p-4">
            <p className="text-xs text-muted-foreground">Lucro projetado</p>
            <p
              className={`mt-1 text-2xl font-bold ${profit >= 0 ? "text-success-foreground" : "text-destructive"}`}
            >
              {formatCurrency(profit)}
            </p>
          </div>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Base mensal: {formatCurrency(monthlyRevenue)} de receita recorrente ·{" "}
          {formatCurrency(monthlyMaintenance)} de manutenção (média dos últimos
          90 dias).
        </p>
      </CardContent>
    </Card>
  );
}
