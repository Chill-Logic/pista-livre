import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { ContractTemplateForm } from "@/components/organisms/contract-template-form";
import { container } from "@/infra/container";
import { createTemplateAction } from "../actions";

export default function NewContractTemplatePage() {
  const catalog = container.contracts.describeVariables();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href="/gestao/modelos">← Modelos</Link>
        </Button>
        <h1 className="text-2xl font-bold">Novo modelo</h1>
      </div>

      <Card>
        <CardContent className="pt-6">
          <ContractTemplateForm
            action={createTemplateAction}
            catalog={catalog}
            submitLabel="Criar modelo"
          />
        </CardContent>
      </Card>
    </div>
  );
}
