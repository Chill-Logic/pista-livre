import Link from "next/link";
import { Button } from "@/components/atoms/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { StatCard } from "@/components/molecules/stat-card";
import { LiveActivityFeed } from "@/components/organisms/live-activity-feed";
import { container } from "@/infra/container";
import type { VehicleStatus } from "@/core/vehicles/vehicle.entity";

async function countByStatus(status?: VehicleStatus): Promise<number> {
  const page = await container.vehicles.list({ status, page: 1, pageSize: 1 });
  return page.total;
}

export default async function DashboardPage() {
  const [total, available, rented] = await Promise.all([
    countByStatus(),
    countByStatus("AVAILABLE"),
    countByStatus("RENTED"),
  ]);

  const stats = [
    { label: "Total de veículos", value: total },
    { label: "Disponíveis", value: available },
    { label: "Alugados", value: rented },
  ];

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Painel</h1>
        <Button asChild>
          <Link href="/gestao/veiculos/novo">+ Novo veículo</Link>
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {stats.map((stat) => (
          <StatCard key={stat.label} label={stat.label} value={stat.value} />
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Atividade em tempo real</CardTitle>
        </CardHeader>
        <CardContent>
          <LiveActivityFeed />
        </CardContent>
      </Card>
    </div>
  );
}
