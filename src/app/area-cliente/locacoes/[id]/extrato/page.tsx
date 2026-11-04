import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import {
  RentStatementView,
  statementModeFromParam,
} from "@/components/organisms/rent-statement-view";
import { container } from "@/infra/container";
import { requireCustomer } from "@/lib/customer-auth";
import { customerDebtOriginLabel } from "@/lib/labels";
import { isDomainError, isNotFoundError } from "@/core/shared/errors";

/**
 * Extrato do aluguel no portal: o locatário confere quanto falta, o calendário
 * e os pagamentos dele, no modelo que preferir, e exporta o PDF se quiser.
 */
export default async function CustomerRentalStatementPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const customer = await requireCustomer();
  const { id } = await params;
  const query = await searchParams;
  const mode = statementModeFromParam(
    typeof query.modelo === "string" ? query.modelo : undefined,
  );

  const rental = await container.rentals.getById(id).catch((error) => {
    if (isNotFoundError(error)) notFound();
    throw error;
  });
  if (rental.customer.id !== customer.id) notFound(); // not yours → 404

  const model = await container.rentStatements
    .buildModel(id, { mode }, customerDebtOriginLabel)
    .catch((error) => {
      // Locação sem razão de aluguel (ex.: ainda sem cobrança) não tem extrato.
      if (isDomainError(error) && error.code === "VALIDATION_ERROR") return null;
      throw error;
    });

  return (
    <div className="space-y-4">
      <Button asChild variant="link" className="px-0 text-muted-foreground">
        <Link href={`/area-cliente/locacoes/${id}`}>← Voltar à locação</Link>
      </Button>
      <div>
        <h1 className="text-2xl font-bold">Extrato</h1>
        <p className="text-sm text-muted-foreground">
          {rental.vehicle.brand} {rental.vehicle.model} · {rental.vehicle.plate}
        </p>
      </div>
      {model ? (
        <RentStatementView
          model={model}
          modeHref={{
            saldo: `/area-cliente/locacoes/${id}/extrato?modelo=saldo`,
            dia: `/area-cliente/locacoes/${id}/extrato?modelo=dia`,
          }}
          pdfHref={`/api/rentals/${id}/statement?modelo=${mode === "BY_DAY" ? "dia" : "saldo"}`}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          Esta locação ainda não tem extrato de aluguel.
        </p>
      )}
    </div>
  );
}
