import Link from "next/link";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Button } from "@/components/atoms/button";
import { StaffLeadForm } from "@/components/organisms/staff-lead-form";
import { container } from "@/infra/container";
import { createStaffLeadAction } from "../actions";

export default async function NewLeadPage() {
  const vehicles = await container.vehicles.listAll();
  const seen = new Set<string>();
  const models: { id: string; label: string }[] = [];
  for (const v of vehicles) {
    if (seen.has(v.model.id)) continue;
    seen.add(v.model.id);
    models.push({ id: v.model.id, label: `${v.brand.name} ${v.model.name}` });
  }
  models.sort((a, b) => a.label.localeCompare(b.label));

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href="/gestao/crm">← CRM</Link>
        </Button>
        <h1 className="text-2xl font-bold">Novo lead</h1>
      </div>
      <p className="text-sm text-muted-foreground">
        Cadastro manual (outbound): prospecção, indicação, ligação, balcão. A
        origem escolhida entra na atribuição do funil.
      </p>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dados do lead</CardTitle>
        </CardHeader>
        <CardContent>
          <StaffLeadForm action={createStaffLeadAction} models={models} />
        </CardContent>
      </Card>
    </div>
  );
}
