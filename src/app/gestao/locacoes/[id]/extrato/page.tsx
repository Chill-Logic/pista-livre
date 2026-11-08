import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import {
  RentStatementView,
  statementModeFromParam,
} from "@/components/organisms/rent-statement-view";
import { container } from "@/infra/container";
import { requireStaff } from "@/lib/staff-auth";
import { customerDebtOriginLabel, terminationReasonsLabel } from "@/lib/labels";
import { isDomainError, isNotFoundError } from "@/core/shared/errors";

const dateParam = (value: string | string[] | undefined): string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";

/**
 * Extrato do aluguel em tela, para o staff conferir antes de (talvez) exportar
 * o PDF. Mesmo período da conciliação (`?de=&ate=`) e o modelo em `?modelo=`.
 */
export default async function RentalStatementPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireStaff();
  const { id } = await params;
  const query = await searchParams;
  const de = dateParam(query.de);
  const ate = dateParam(query.ate);
  const modelo = typeof query.modelo === "string" ? query.modelo : undefined;
  const mode = statementModeFromParam(modelo);

  const model = await container.rentStatements
    .buildModel(
      id,
      {
        from: de ? new Date(`${de}T00:00:00Z`) : null,
        through: ate ? new Date(`${ate}T00:00:00Z`) : null,
        mode,
        terminationReasonsLabel,
      },
      customerDebtOriginLabel,
    )
    .catch((error) => {
      if (isNotFoundError(error)) notFound();
      // Locação sem razão de aluguel (ex.: ainda sem cobrança) não tem extrato.
      if (isDomainError(error) && error.code === "VALIDATION_ERROR") return null;
      throw error;
    });

  const href = (base: string, slug: string) =>
    `${base}?${new URLSearchParams({ ...(de ? { de } : {}), ...(ate ? { ate } : {}), modelo: slug })}`;
  const slug = mode === "BY_DAY" ? "dia" : "saldo";

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Button asChild variant="link" className="px-0 text-muted-foreground">
        <Link href={`/gestao/locacoes/${id}`}>← Voltar à locação</Link>
      </Button>
      <div>
        <h1 className="text-2xl font-bold">Extrato</h1>
        {model ? (
          <p className="text-sm text-muted-foreground">
            {model.customerName} · {model.vehicleLabel} · {model.plate}
          </p>
        ) : null}
      </div>
      {model ? (
        <RentStatementView
          model={model}
          modeHref={{
            saldo: href(`/gestao/locacoes/${id}/extrato`, "saldo"),
            dia: href(`/gestao/locacoes/${id}/extrato`, "dia"),
          }}
          pdfHref={href(`/api/rentals/${id}/statement`, slug)}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          Esta locação ainda não tem extrato de aluguel.
        </p>
      )}
    </div>
  );
}
