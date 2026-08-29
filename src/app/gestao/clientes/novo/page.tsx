import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { CustomerForm } from "@/components/organisms/customer-form";
import { createCustomerAction } from "../actions";

export default function NewCustomerPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href="/gestao/clientes">← Clientes</Link>
        </Button>
        <h1 className="text-2xl font-bold">Novo cliente</h1>
      </div>

      <Card>
        <CardContent className="pt-6">
          <CustomerForm action={createCustomerAction} submitLabel="Criar cliente" />
        </CardContent>
      </Card>
    </div>
  );
}
