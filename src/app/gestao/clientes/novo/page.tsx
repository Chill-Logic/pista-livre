import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { CustomerForm } from "@/components/organisms/customer-form";
import { createCustomerAction } from "../actions";

export default async function NewCustomerPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const str = (v: string | string[] | undefined) =>
    (Array.isArray(v) ? v[0] : v) || undefined;

  // Pré-preenchimento vindo da conversão de um lead (CRM).
  const defaults = {
    name: str(sp.name),
    email: str(sp.email),
    phone: str(sp.phone),
    leadId: str(sp.leadId),
  };
  const fromLead = Boolean(defaults.leadId);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href={fromLead ? `/gestao/crm/${defaults.leadId}` : "/gestao/clientes"}>
            ← {fromLead ? "Lead" : "Clientes"}
          </Link>
        </Button>
        <h1 className="text-2xl font-bold">Novo cliente</h1>
      </div>

      {fromLead ? (
        <p className="text-sm text-muted-foreground">
          Convertendo um lead — nome, telefone e e-mail já vieram preenchidos.
          Ao salvar, o lead é marcado como efetivado e vinculado a este cliente.
        </p>
      ) : null}

      <Card>
        <CardContent className="pt-6">
          <CustomerForm
            action={createCustomerAction}
            defaults={defaults}
            submitLabel="Criar cliente"
          />
        </CardContent>
      </Card>
    </div>
  );
}
