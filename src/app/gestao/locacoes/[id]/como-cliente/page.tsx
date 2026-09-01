import Link from "next/link";
import { notFound } from "next/navigation";
import { Eye } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { container } from "@/infra/container";
import { requireStaff } from "@/lib/staff-auth";
import { NotFoundError } from "@/core/shared/errors";
import type { Rental } from "@/core/rentals/rental.entity";
import { CustomerRentalContent } from "@/app/area-cliente/locacoes/[id]/rental-content";

/**
 * Pré-visualização "ver como cliente": o staff audita a locação exatamente como
 * o locatário a enxerga no portal, em SOMENTE LEITURA (sem botões de ação). Útil
 * para conferir a divulgação progressiva por status (assinatura → caução → ativa).
 */
export default async function RentalAsCustomerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await requireStaff();

  let rental: Rental;
  try {
    rental = await container.rentals.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href={`/gestao/locacoes/${id}`}>← Voltar à locação</Link>
        </Button>
      </div>
      <div className="flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs text-muted-foreground">
        <Eye className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <p>
          <span className="font-medium text-foreground">
            Pré-visualização como cliente
          </span>{" "}
          — é exatamente o que {rental.customer.name} vê no portal, somente
          leitura. Mude o status da locação para conferir cada etapa.
        </p>
      </div>
      <CustomerRentalContent
        rental={rental}
        customerId={rental.customer.id}
        interactive={false}
      />
    </div>
  );
}
