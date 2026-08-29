import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { CustomerForm } from "@/components/organisms/customer-form";
import { container } from "@/infra/container";
import { NotFoundError } from "@/core/shared/errors";
import type { Customer } from "@/core/customers/customer.entity";
import { updateCustomerAction } from "../../actions";

export default async function EditCustomerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let customer: Customer;
  try {
    customer = await container.customers.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href={`/gestao/clientes/${id}`}>← {customer.name}</Link>
        </Button>
        <h1 className="text-2xl font-bold">Editar cliente</h1>
      </div>

      <Card>
        <CardContent className="pt-6">
          <CustomerForm
            action={updateCustomerAction}
            customer={customer}
            submitLabel="Salvar alterações"
          />
        </CardContent>
      </Card>
    </div>
  );
}
