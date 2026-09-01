import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { ContractEditor } from "@/components/organisms/contract-editor";
import { CnhCaptureForm } from "@/components/organisms/cnh-capture-form";
import { container } from "@/infra/container";
import { NotFoundError } from "@/core/shared/errors";
import type { Rental } from "@/core/rentals/rental.entity";
import { isCnhValid, type Customer } from "@/core/customers/customer.entity";

function dateValue(date: Date | null): string {
  return date ? new Date(date).toISOString().slice(0, 10) : "";
}

export default async function NewContractPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ template?: string; cnh?: string }>;
}) {
  const { id } = await params;
  const { template, cnh } = await searchParams;

  let rental: Rental;
  try {
    rental = await container.rentals.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const templates = await container.contractTemplates.listActive();

  const header = (
    <div className="flex items-center gap-3">
      <Button asChild variant="link" className="px-0 text-muted-foreground">
        <Link href={`/gestao/locacoes/${id}`}>← {rental.code}</Link>
      </Button>
      <h1 className="text-2xl font-bold">Gerar contrato</h1>
    </div>
  );

  if (templates.length === 0) {
    return (
      <div className="space-y-6">
        {header}
        <Card>
          <CardContent className="space-y-3 pt-6 text-sm text-muted-foreground">
            <p>Nenhum modelo de contrato cadastrado ainda.</p>
            <Button asChild>
              <Link href="/gestao/modelos-contrato/novo">
                Criar modelo de contrato
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Step 1: pick a template.
  if (!template) {
    return (
      <div className="space-y-6">
        {header}
        <Card className="divide-y divide-border overflow-hidden">
          {templates.map((t) => (
            <Link
              key={t.id}
              href={`/gestao/locacoes/${id}/contrato/novo?template=${t.id}`}
              className="flex items-center justify-between px-4 py-3 transition-colors hover:bg-muted/50"
            >
              <span className="font-medium">{t.name}</span>
              <span className="text-xs text-muted-foreground">
                Usar este modelo →
              </span>
            </Link>
          ))}
        </Card>
      </div>
    );
  }

  const customer: Customer = await container.customers.getById(
    rental.customer.id,
  );
  const cnhOk = isCnhValid(customer);

  // Step 2: require a valid CNH before generating (reused across contracts,
  // re-captured only when expired or when explicitly editing).
  if (!cnhOk || cnh === "edit") {
    return (
      <div className="space-y-6">
        {header}
        <Card>
          <CardContent className="space-y-3 pt-6">
            {customer.driverLicense && !cnhOk ? (
              <p className="text-sm text-destructive">
                A CNH cadastrada está vencida ou incompleta. Atualize para
                continuar.
              </p>
            ) : null}
            <CnhCaptureForm
              customerId={customer.id}
              rentalId={id}
              templateId={template}
              defaultNumber={customer.driverLicense ?? ""}
              defaultIssued={dateValue(customer.driverLicenseIssuedAt)}
              defaultValid={dateValue(customer.driverLicenseValidUntil)}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  // Step 3: merged, editable preview.
  const { html } = await container.contracts.buildDraft(id, template);

  return (
    <div className="space-y-6">
      {header}
      <p className="text-sm text-muted-foreground">
        CNH do cliente: {customer.driverLicense} · válida até{" "}
        {dateValue(customer.driverLicenseValidUntil)
          .split("-")
          .reverse()
          .join("/")}{" "}
        ·{" "}
        <Link
          href={`/gestao/locacoes/${id}/contrato/novo?template=${template}&cnh=edit`}
          className="underline hover:text-primary"
        >
          editar
        </Link>
      </p>
      <ContractEditor
        rentalId={id}
        templateId={template}
        initialHtml={html}
        aiEnabled={container.contractAssistant.enabled}
      />
    </div>
  );
}
