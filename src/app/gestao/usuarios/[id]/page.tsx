import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { Button } from "@/components/atoms/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { UserEditForm } from "@/components/organisms/user-edit-form";
import { UserPasswordForm } from "@/components/organisms/user-password-form";
import { DeleteUserButton } from "@/components/molecules/delete-user-button";
import { container } from "@/infra/container";
import { NotFoundError } from "@/core/shared/errors";
import { userRoleLabel } from "@/lib/labels";
import { formatCalendarDate } from "@/lib/format";
import { maskCpf } from "@/lib/masks";
import type { User } from "@/core/users/user.entity";

export default async function UserDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let user: User;
  try {
    user = await container.users.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const session = await auth();
  const isSelf = session?.user?.id === user.id;
  const isAdmin = session?.user?.role === "ADMIN";
  const canEditData = isAdmin || isSelf;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href="/gestao/usuarios">← Usuários</Link>
        </Button>
        <h1 className="text-2xl font-bold">{user.name}</h1>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Dados</CardTitle>
          </CardHeader>
          <CardContent>
            {canEditData ? (
              <UserEditForm user={user} canEditRole={isAdmin} />
            ) : (
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-muted-foreground">E-mail</dt>
                  <dd className="text-sm font-medium">{user.email}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">CPF</dt>
                  <dd className="text-sm font-medium">
                    {user.cpf ? maskCpf(user.cpf) : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">
                    Data de nascimento
                  </dt>
                  <dd className="text-sm font-medium">
                    {user.birthDate ? formatCalendarDate(user.birthDate) : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Perfil</dt>
                  <dd className="text-sm font-medium">
                    {userRoleLabel(user.role)}
                  </dd>
                </div>
              </dl>
            )}
          </CardContent>
        </Card>

        <div className="space-y-6">
          {isSelf || isAdmin ? (
            <Card>
              <CardHeader>
                <CardTitle>Senha</CardTitle>
                <CardDescription>
                  {isSelf
                    ? "Informe a senha atual e a nova para alterar."
                    : "Informe a SUA senha atual e a nova senha deste usuário."}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <UserPasswordForm userId={user.id} isSelf={isSelf} />
              </CardContent>
            </Card>
          ) : null}

          {canEditData ? (
            <Card>
              <CardHeader>
                <CardTitle>Excluir</CardTitle>
                <CardDescription>
                  {isSelf
                    ? "Exclui a sua conta e encerra a sessão."
                    : "Remove o usuário e seu acesso ao sistema."}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <DeleteUserButton userId={user.id} userName={user.name} />
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
