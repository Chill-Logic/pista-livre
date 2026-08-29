import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { RequirementsManager } from "@/components/organisms/requirements-manager";
import { container } from "@/infra/container";

export default async function VehicleTypeRequirementsPage({
  params,
}: {
  params: Promise<{ typeId: string }>;
}) {
  const { typeId } = await params;

  const types = await container.vehicleTypes.list();
  const type = types.find((t) => t.id === typeId);
  if (!type) notFound();

  const requirements =
    await container.inspectionRequirements.listByVehicleType(typeId);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href="/gestao/modelos-vistoria">← Modelos de vistoria</Link>
        </Button>
        <h1 className="text-2xl font-bold">Vistoria de {type.name}</h1>
      </div>
      <p className="text-sm text-muted-foreground">
        Defina os itens que a vistoria deste tipo exige. A quilometragem é sempre
        solicitada automaticamente.
      </p>

      <Card>
        <CardContent className="pt-6">
          <RequirementsManager
            vehicleTypeId={typeId}
            requirements={requirements}
          />
        </CardContent>
      </Card>
    </div>
  );
}
