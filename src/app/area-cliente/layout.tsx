import Link from "next/link";
import { LogOut, KeyRound } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { container } from "@/infra/container";
import { getCustomer } from "@/lib/customer-auth";
import { customerLogoutAction } from "@/app/area-cliente/actions";

export default async function CustomerAreaLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const customer = await getCustomer();

  // The middleware guards protected routes and bounces non-customers away, so an
  // unauthenticated request only reaches here for the public /area-cliente/entrar
  // page — render it bare (no header).
  if (!customer) return <>{children}</>;

  // Keep "último acesso" fresh while the session stays open (throttled).
  await container.customers.touchLastSeen(customer.id);

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-10 border-b bg-card">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 py-3">
          <Link href="/area-cliente" className="text-lg font-bold text-primary">
            Pista Livre
          </Link>
          <div className="flex items-center gap-1">
            <span className="mr-1 hidden max-w-[10rem] truncate text-sm text-muted-foreground sm:inline">
              {customer.name}
            </span>
            <Button asChild variant="ghost" size="icon" title="Trocar senha">
              <Link href="/area-cliente/senha">
                <KeyRound className="h-4 w-4" />
              </Link>
            </Button>
            <form action={customerLogoutAction}>
              <Button variant="ghost" size="icon" title="Sair" type="submit">
                <LogOut className="h-4 w-4" />
              </Button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-6">{children}</main>
    </div>
  );
}
