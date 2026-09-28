import Link from "next/link";
import { Button } from "@/components/atoms/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { PlanForm } from "@/components/organisms/plan-form";
import { createPlanAction } from "../actions";

export default function NewPlanPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href="/gestao/planos">← Planos</Link>
        </Button>
        <h1 className="text-2xl font-bold">Novo plano</h1>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dados do plano</CardTitle>
        </CardHeader>
        <CardContent>
          <PlanForm action={createPlanAction} />
        </CardContent>
      </Card>
    </div>
  );
}
