import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/atoms/card";
import { CustomerPasswordForm } from "@/components/organisms/customer-password-form";
import { requireCustomer } from "@/lib/customer-auth";

export default async function CustomerPasswordPage() {
  await requireCustomer();

  return (
    <div className="space-y-4">
      <Button asChild variant="link" className="px-0 text-muted-foreground">
        <Link href="/area-cliente">← Minhas locações</Link>
      </Button>

      <Card className="mx-auto max-w-sm">
        <CardHeader>
          <CardTitle className="text-base">Trocar senha</CardTitle>
          <p className="text-xs text-muted-foreground">
            No primeiro acesso a senha é o seu CPF. Defina uma senha pessoal.
          </p>
        </CardHeader>
        <CardContent>
          <CustomerPasswordForm />
        </CardContent>
      </Card>
    </div>
  );
}
