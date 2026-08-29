import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Badge } from "@/components/atoms/badge";
import { auth } from "@/lib/auth";
import { container } from "@/infra/container";
import { userRoleLabel } from "@/lib/labels";
import { formatDateTime } from "@/lib/format";

export default async function UsersPage() {
  const [users, session] = await Promise.all([container.users.list(), auth()]);
  const isAdmin = session?.user?.role === "ADMIN";

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Usuários</h1>
        {isAdmin ? (
          <Button asChild>
            <Link href="/gestao/usuarios/novo">+ Novo usuário</Link>
          </Button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {users.map((user) => (
          <Link
            key={user.id}
            href={`/gestao/usuarios/${user.id}`}
            className="block rounded-lg border bg-card p-4 transition-colors hover:border-primary/40"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-medium">{user.name}</span>
              <Badge variant="neutral">{userRoleLabel(user.role)}</Badge>
            </div>
            <p className="mt-1 truncate text-sm text-muted-foreground">
              {user.email}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Criado em {user.createdAt.toLocaleDateString("pt-BR")}
            </p>
            {isAdmin ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Último acesso:{" "}
                {user.lastLoginAt
                  ? formatDateTime(user.lastLoginAt)
                  : "nunca acessou"}
              </p>
            ) : null}
          </Link>
        ))}
      </div>
    </div>
  );
}
