import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { SupplierForm } from "@/components/organisms/supplier-form";
import { createSupplierAction } from "@/app/gestao/fornecedores/actions";

export default function NewSupplierPage() {
  return (
    <div className="space-y-4">
      <Button asChild variant="link" className="px-0 text-muted-foreground">
        <Link href="/gestao/fornecedores">← Fornecedores</Link>
      </Button>
      <h1 className="text-2xl font-bold">Novo fornecedor</h1>
      <Card>
        <CardContent className="pt-6">
          <SupplierForm action={createSupplierAction} />
        </CardContent>
      </Card>
    </div>
  );
}
