import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { AppShell } from "@/components/organisms/app-shell";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  if (!session?.user) redirect("/entrar");

  return (
    <AppShell userName={session.user.name ?? session.user.email ?? "User"}>
      {children}
    </AppShell>
  );
}
