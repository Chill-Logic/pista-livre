import { auth } from "@/lib/auth";
import { container } from "@/infra/container";
import { AppShell } from "@/components/organisms/app-shell";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();

  // The middleware is the guard: it redirects protected /gestao routes to the
  // login and bounces non-staff away. So an unauthenticated request only reaches
  // here for the public /gestao/entrar page — render it bare (no sidebar).
  if (session?.user?.kind !== "user") {
    return <>{children}</>;
  }

  // Keep "último acesso" fresh while the session stays open (throttled).
  await container.users.touchLastSeen(session.user.id);

  return (
    <AppShell userName={session.user.name ?? session.user.email ?? "User"}>
      {children}
    </AppShell>
  );
}
