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
import { BirthdayBanner } from "@/components/organisms/birthday-banner";
import { DonutChart } from "@/components/molecules/charts/donut-chart";
import { BarSeriesChart } from "@/components/molecules/charts/bar-series-chart";
import { HBarChart, type HBarDatum } from "@/components/molecules/charts/hbar-chart";
import { container } from "@/infra/container";
import { formatCurrency, formatCalendarDate } from "@/lib/format";
import { colorAt, CHART_COLORS, FLEET_STATUS_COLORS } from "@/lib/chart";
import { paymentPurposeLabel, leadStatusLabel } from "@/lib/labels";
import { LEAD_STATUSES } from "@/core/crm/lead.entity";

export const dynamic = "force-dynamic";

function money(n: number): string {
  return formatCurrency(n);
}

const FUNNEL_STAGES = LEAD_STATUSES.filter((s) => s !== "LOST");

export default async function DashboardPage() {
  const [d, delinq, funnel, birthdays] = await Promise.all([
    container.analytics.getDashboard(),
    container.billing.getDelinquencyStats(),
    container.crm.funnel(),
    container.birthdays.today(),
  ]);

  // Saldos read-through — podem estar fora do ar / não configurados.
  let asaasBalance: number | null = null;
  try {
    asaasBalance = await container.billing.getBalance();
  } catch {
    // Asaas indisponível
  }
  let bankBalance: number | null = null;
  try {
    bankBalance = (await container.bankReader.getBalance())?.available ?? null;
  } catch {
    // banco indisponível
  }
  const hasBalance = asaasBalance != null || bankBalance != null;
  const consolidated = (asaasBalance ?? 0) + (bankBalance ?? 0);

  const openLeads = FUNNEL_STAGES.reduce(
    (s, k) => s + (funnel.byStatus[k] ?? 0),
    0,
  );

  // ── Financeiro ──
  const overdueByPurpose = delinq.overdueByPurpose.map((p, i) => ({
    label: paymentPurposeLabel(p.purpose),
    value: p.amount,
    color: colorAt(i),
  }));
  const topDebtors: HBarDatum[] = delinq.delinquentCustomers
    .slice(0, 6)
    .map((c) => ({
      label: c.name,
      value: c.amount,
      display: money(c.amount),
      color: CHART_COLORS[0],
    }));

  // ── CRM ──
  const funnelBars: HBarDatum[] = FUNNEL_STAGES.map((s) => ({
    label: leadStatusLabel(s),
    value: funnel.byStatus[s] ?? 0,
    display: String(funnel.byStatus[s] ?? 0),
    color: CHART_COLORS[1],
  }));
  const sourceData = funnel.bySource.map((s) => ({
    label: s.source,
    leads: s.total,
    efetivados: s.won,
  }));

  // ── Frota / manutenção ──
  const fleetSlices = [
    { label: "Disponíveis", value: d.fleet.available, color: FLEET_STATUS_COLORS.AVAILABLE },
    { label: "Alugados", value: d.fleet.rented, color: FLEET_STATUS_COLORS.RENTED },
    { label: "Em manutenção", value: d.fleet.maintenance, color: FLEET_STATUS_COLORS.MAINTENANCE },
    { label: "Inativos", value: d.fleet.inactive, color: FLEET_STATUS_COLORS.INACTIVE },
  ].filter((s) => s.value > 0);
  const typeSlices = d.maintenance.byType.map((t, i) => ({
    label: t.label,
    value: t.count,
    color: colorAt(i),
  }));

  const monthly = d.monthly.map((m) => ({
    label: m.label,
    maintenances: m.maintenances,
    inspections: m.inspections,
    cost: m.maintenanceCost,
  }));

  const costByVehicle: HBarDatum[] = d.maintenance.costByVehicle
    .slice(0, 8)
    .map((v) => ({
      label: v.plate,
      value: v.cost,
      display: money(v.cost),
    }));
  const serviceItems: HBarDatum[] = d.maintenance.byService
    .slice(0, 8)
    .map((s) => ({
      label: s.label,
      value: s.count,
      display: String(s.count),
      color: CHART_COLORS[3],
    }));

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-bold">Painel</h1>

      {/* Aniversariantes — some quando não há ninguém fazendo aniversário. */}
      <BirthdayBanner birthdays={birthdays} />

      {/* KPIs — visão de abertura */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard label="Saldo consolidado" value={hasBalance ? money(consolidated) : "—"} />
        <StatCard label="Vencido em aberto" value={money(delinq.overdue.amount)} />
        <StatCard label="Locações ativas" value={d.activeRentals} />
        <StatCard label="Frota" value={d.fleet.total} />
        <StatCard label="Leads no funil" value={openLeads} />
      </div>

      {/* Financeiro real */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Inadimplência por finalidade</CardTitle>
            <p className="text-xs text-muted-foreground">
              {delinq.overdue.count} cobrança
              {delinq.overdue.count === 1 ? "" : "s"} vencida
              {delinq.overdue.count === 1 ? "" : "s"} em aberto.
            </p>
          </CardHeader>
          <CardContent>
            {overdueByPurpose.length ? (
              <DonutChart data={overdueByPurpose} centerLabel="vencido" format="currency" />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Nenhuma cobrança vencida. 🎉
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Maiores devedores</CardTitle>
            <p className="text-xs text-muted-foreground">
              Total vencido por cliente.
            </p>
          </CardHeader>
          <CardContent>
            {topDebtors.length ? (
              <HBarChart data={topDebtors} format="currency" />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Sem devedores no momento.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* CRM real */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Funil de leads</CardTitle>
            <p className="text-xs text-muted-foreground">Leads por estágio.</p>
          </CardHeader>
          <CardContent>
            <HBarChart data={funnelBars} labelWidth={110} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Conversão por origem</CardTitle>
            <p className="text-xs text-muted-foreground">
              Leads x efetivados (atribuição first-touch).
            </p>
          </CardHeader>
          <CardContent>
            {sourceData.length ? (
              <BarSeriesChart
                data={sourceData}
                series={[
                  { key: "leads", name: "Leads", color: CHART_COLORS[1] },
                  { key: "efetivados", name: "Efetivados", color: CHART_COLORS[2] },
                ]}
              />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Sem leads ainda.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Frota / manutenção */}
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
              <p className="py-8 text-center text-sm text-muted-foreground">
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
            <BarSeriesChart
              data={monthly}
              series={[
                { key: "maintenances", name: "Manutenções", color: CHART_COLORS[0] },
                { key: "inspections", name: "Vistorias", color: CHART_COLORS[1] },
              ]}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Gasto com manutenção por mês</CardTitle>
          </CardHeader>
          <CardContent>
            <BarSeriesChart
              data={monthly}
              series={[{ key: "cost", name: "Custo", color: CHART_COLORS[4] }]}
              format="currency"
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
            {costByVehicle.length ? (
              <HBarChart data={costByVehicle} labelWidth={90} format="currency" />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Sem custos registrados.
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Serviços mais realizados</CardTitle>
          </CardHeader>
          <CardContent>
            {serviceItems.length ? (
              <HBarChart data={serviceItems} labelWidth={150} />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Sem serviços registrados.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Manutenção por veículo (tabela) */}
      <Card>
        <CardHeader>
          <CardTitle>Veículos — manutenção</CardTitle>
          <p className="text-xs text-muted-foreground">
            Ordenado por gasto de manutenção (maior primeiro).
          </p>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Veículo</TableHead>
                  <TableHead className="text-right">Gasto manut.</TableHead>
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
                      {money(v.maintenanceCost)}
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
