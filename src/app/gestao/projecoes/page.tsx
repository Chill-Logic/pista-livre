import {
  OperationSimulator,
  type SimVehicle,
} from "@/components/organisms/operation-simulator";
import { container } from "@/infra/container";

export const dynamic = "force-dynamic";

/**
 * Projeções — simulador de faturamento/lucro/despesas (frontend-only), semeado
 * com custos reais (fornecedores por veículo, financiamentos, overhead). Saiu do
 * painel para dar lugar ao dashboard operacional; o estado `?sim=` funciona igual.
 */
export default async function ProjectionsPage({
  searchParams,
}: {
  searchParams: Promise<{ sim?: string }>;
}) {
  const { sim } = await searchParams;
  const d = await container.analytics.getDashboard();

  const simVehicles: SimVehicle[] = d.vehicleRanking.map((v) => ({
    id: v.vehicleId,
    label: v.label,
    plate: v.plate,
    rented: v.status === "RENTED",
    weeklyRent: v.weeklyRent,
    supplierMonthly: v.supplierMonthly,
    financings: v.financings.map((f) => ({
      monthly: f.monthlyAmount,
      remaining: f.remainingInstallments,
    })),
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Projeções</h1>
        <p className="text-sm text-muted-foreground">
          Simule aquisições, aluguel, manutenção e custos fixos. Começa semeado
          com os custos reais da operação; compartilhe pelo link.
        </p>
      </div>

      <OperationSimulator
        vehicles={simVehicles}
        defaultMonthlyMaintenance={d.conservative.monthlyPerVehicle}
        defaultCompanyMonthly={
          d.companyMonthlySuppliers + d.companyMonthlyDebts
        }
        companyDebtsMonthly={d.companyMonthlyDebts}
        worst={d.conservative.worstVehicle}
        initialSim={sim}
      />
    </div>
  );
}
