import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { ProposalTemplateForm } from "@/components/organisms/proposal-template-form";
import { container } from "@/infra/container";
import { createProposalTemplateAction } from "../actions";

export default function NewProposalTemplatePage() {
  const catalog = container.proposals.describeVariables();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href="/gestao/modelos-proposta">← Modelos de proposta</Link>
        </Button>
        <h1 className="text-2xl font-bold">Novo modelo de proposta</h1>
      </div>
      <Card>
        <CardContent className="pt-6">
          <ProposalTemplateForm
            action={createProposalTemplateAction}
            catalog={catalog}
            submitLabel="Criar modelo"
          />
        </CardContent>
      </Card>
    </div>
  );
}
