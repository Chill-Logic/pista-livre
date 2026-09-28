import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { PlanForm } from "@/components/organisms/plan-form";
import { container } from "@/infra/container";
import { deletePlanAction, updatePlanAction } from "../actions";

export default async function PlanPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const plan = await container.plans.findById(id);
  if (!plan) notFound();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="link" className="px-0 text-muted-foreground">
            <Link href="/gestao/planos">← Planos</Link>
          </Button>
          <h1 className="text-2xl font-bold">{plan.name}</h1>
        </div>
        <ConfirmActionButton
          action={deletePlanAction}
          hidden={{ planId: plan.id }}
          title={`Excluir o plano "${plan.name}"?`}
          description="Ele deixa de ser oferecido no questionário. Leads que já escolheram este plano mantêm o registro."
          confirmLabel="Excluir plano"
          triggerLabel="Excluir"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dados do plano</CardTitle>
        </CardHeader>
        <CardContent>
          <PlanForm action={updatePlanAction} plan={plan} />
        </CardContent>
      </Card>
    </div>
  );
}
