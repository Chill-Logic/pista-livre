import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/atoms/card";
import { InspectionPolicyForm } from "@/components/organisms/inspection-policy-form";
import { container } from "@/infra/container";

export default async function InspectionTemplatesPage() {
  const [types, policy] = await Promise.all([
    container.vehicleTypes.list(),
    container.inspectionPolicy.get(),
  ]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Modelos de vistoria</h1>

      <Card>
        <CardHeader>
          <CardTitle>Requisitos por tipo de veículo</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-border rounded-lg border">
            {types.map((t) => (
              <li key={t.id}>
                <Link
                  href={`/gestao/modelos-vistoria/${t.id}`}
                  className="flex items-center justify-between px-4 py-3 transition-colors hover:bg-muted/50"
                >
                  <span className="font-medium">{t.name}</span>
                  <span className="text-xs text-muted-foreground">
                    Configurar →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cadência (política de vistorias)</CardTitle>
        </CardHeader>
        <CardContent>
          <InspectionPolicyForm policy={policy} />
        </CardContent>
      </Card>
    </div>
  );
}
