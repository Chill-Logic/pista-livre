import Link from "next/link";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/atoms/table";
import { StatCard } from "@/components/molecules/stat-card";
import { DonutChart } from "@/components/molecules/donut-chart";
import { HBarList, type HBarItem } from "@/components/molecules/hbar-list";
import { TimeBars } from "@/components/molecules/time-bars";
import { ProjectionPanel } from "@/components/organisms/projection-panel";
import { container } from "@/infra/container";
import { formatCurrency, formatCalendarDate } from "@/lib/format";
import { colorAt } from "@/lib/chart";

const STATUS_COLORS: Record<string, string> = {
  AVAILABLE: "#10B981",
  RENTED: "#3B82F6",
  MAINTENANCE: "#F59E0B",
  INACTIVE: "#64748B",
};

const POSITIVE = "#10B981";
const NEGATIVE = "#E4141B";

function money(n: number): string {
  return formatCurrency(n);
}

export default async function DashboardPage() {
  const d = await container.analytics.getDashboard();

  const fleetSlices = [
    { label: "Disponíveis", value: d.fleet.available, color: STATUS_COLORS.AVAILABLE },
    { label: "Alugados", value: d.fleet.rented, color: STATUS_COLORS.RENTED },
    { label: "Em manutenção", value: d.fleet.maintenance, color: STATUS_COLORS.MAINTENANCE },
    { label: "Inativos", value: d.fleet.inactive, color: STATUS_COLORS.INACTIVE },
  ];

  const typeSlices = d.maintenance.byType.map((t, i) => ({
    label: t.label,
    value: t.count,
    color: colorAt(i),
  }));

  // Lucro/prejuízo por veículo — o destaque operacional.
  const resultItems: HBarItem[] = d.vehicleRanking
    .filter((v) => v.revenue > 0 || v.maintenanceCost > 0)
    .map((v) => ({
      label: `${v.label} · ${v.plate}`,
      value: v.result,
      magnitude: Math.abs(v.result),
      display: money(v.result),
      color: v.result >= 0 ? POSITIVE : NEGATIVE,
      sublabel: `Receita ${money(v.revenue)} · Manutenção ${money(v.maintenanceCost)} (${v.maintenanceCount})`,
    }));

  const costByVehicle: HBarItem[] = d.maintenance.costByVehicle
    .slice(0, 10)
    .map((v) => ({
      label: `${v.label} · ${v.plate}`,
      value: v.cost,
      display: money(v.cost),
      sublabel: `${v.count} manutenç${v.count === 1 ? "ão" : "ões"}`,
    }));

  const serviceItems: HBarItem[] = d.maintenance.byService.map((s) => ({
    label: s.label,
    value: s.count,
    display: String(s.count),
    color: "#8B5CF6",
  }));

  const providerItems: HBarItem[] = d.maintenance.byProvider.map((p) => ({
    label: p.label,
    value: p.cost ?? 0,
    display: money(p.cost ?? 0),
    sublabel: `${p.count} manutenç${p.count === 1 ? "ão" : "ões"}`,
    color: "#0EA5E9",
  }));

  const countBars = d.monthly.map((m) => ({
    label: m.label,
    values: [m.maintenances, m.inspections],
  }));
  const costBars = d.monthly.map((m) => ({
    label: m.label,
    values: [m.maintenanceCost],
  }));

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-bold">Painel</h1>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Frota" value={d.fleet.total} />
        <StatCard label="Locações ativas" value={d.activeRentals} />
        <StatCard label="Receita recorrente/mês" value={money(d.monthlyRevenue)} />
        <StatCard
          label="Resultado acumulado"
          value={money(d.resultTotal)}
        />
      </div>

      {/* Projeção */}
      <ProjectionPanel
        monthlyRevenue={d.monthlyRevenue}
        monthlyMaintenance={d.monthlyMaintenance}
      />

      {/* Lucro/prejuízo por veículo */}
      <Card>
        <CardHeader>
          <CardTitle>Resultado por veículo</CardTitle>
          <p className="text-xs text-muted-foreground">
            Receita acumulada menos custo de manutenção. Vermelho = prejuízo —
            comece por aqui.
          </p>
        </CardHeader>
        <CardContent>
          <HBarList
            items={resultItems}
            emptyText="Sem locações/manutenções registradas ainda."
          />
        </CardContent>
      </Card>

      {/* Donuts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Frota por status</CardTitle>
          </CardHeader>
          <CardContent>
            <DonutChart data={fleetSlices} centerLabel="veículos" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Manutenções por tipo</CardTitle>
          </CardHeader>
          <CardContent>
            {typeSlices.length ? (
              <DonutChart data={typeSlices} centerLabel="manutenções" />
            ) : (
              <p className="text-sm text-muted-foreground">
                Nenhuma manutenção registrada.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Séries mensais */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Manutenções e vistorias por mês</CardTitle>
          </CardHeader>
          <CardContent>
            <TimeBars
              data={countBars}
              series={[
                { name: "Manutenções", color: "#E4141B" },
                { name: "Vistorias", color: "#3B82F6" },
              ]}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Gasto com manutenção por mês</CardTitle>
          </CardHeader>
          <CardContent>
            <TimeBars
              data={costBars}
              series={[{ name: "Custo", color: "#F59E0B" }]}
              formatValue={money}
            />
          </CardContent>
        </Card>
      </div>

      {/* Custos detalhados */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Custo de manutenção por veículo</CardTitle>
          </CardHeader>
          <CardContent>
            <HBarList items={costByVehicle} emptyText="Sem custos registrados." />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Serviços mais realizados</CardTitle>
          </CardHeader>
          <CardContent>
            <HBarList items={serviceItems} emptyText="Sem serviços registrados." />
          </CardContent>
        </Card>
      </div>

      {providerItems.length ? (
        <Card>
          <CardHeader>
            <CardTitle>Gasto por oficina / prestador</CardTitle>
          </CardHeader>
          <CardContent>
            <HBarList items={providerItems} />
          </CardContent>
        </Card>
      ) : null}

      {/* Ranking / lucratividade */}
      <Card>
        <CardHeader>
          <CardTitle>Veículos — lucratividade</CardTitle>
          <p className="text-xs text-muted-foreground">
            Ordenado do pior resultado para o melhor.
          </p>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Veículo</TableHead>
                  <TableHead className="text-right">Receita</TableHead>
                  <TableHead className="text-right">Manutenção</TableHead>
                  <TableHead className="text-right">Resultado</TableHead>
                  <TableHead className="text-center">Manut.</TableHead>
                  <TableHead className="text-center">Vistorias</TableHead>
                  <TableHead className="text-right">Km atual</TableHead>
                  <TableHead>Última manut.</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.vehicleRanking.map((v) => (
                  <TableRow key={v.vehicleId}>
                    <TableCell>
                      <Link
                        href={`/gestao/veiculos/${v.vehicleId}`}
                        className="font-medium hover:text-primary"
                      >
                        {v.label}
                      </Link>
                      <span className="block font-mono text-xs text-muted-foreground">
                        {v.plate}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {money(v.revenue)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {money(v.maintenanceCost)}
                      {v.maintenanceRatio != null ? (
                        <span className="block text-xs text-muted-foreground">
                          {Math.round(v.maintenanceRatio * 100)}% da receita
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell
                      className={`text-right font-semibold tabular-nums ${v.result >= 0 ? "text-success-foreground" : "text-destructive"}`}
                    >
                      {money(v.result)}
                    </TableCell>
                    <TableCell className="text-center">
                      {v.maintenanceCount}
                    </TableCell>
                    <TableCell className="text-center">
                      {v.inspectionCount}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {v.currentKm != null
                        ? `${v.currentKm.toLocaleString("pt-BR")} km`
                        : "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {v.lastMaintenance
                        ? formatCalendarDate(v.lastMaintenance)
                        : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
