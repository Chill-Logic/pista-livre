import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { UserForm } from "@/components/organisms/user-form";

export default function NewUserPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href="/gestao/usuarios">← Usuários</Link>
        </Button>
        <h1 className="text-2xl font-bold">Novo usuário</h1>
      </div>

      <UserForm />
    </div>
  );
}
