import { redirect } from "next/navigation";
import { LoginCard } from "@/components/organisms/login-card";
import { auth } from "@/lib/auth";
import { safeInternalPath } from "@/lib/safe-redirect";

export default async function StaffLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const session = await auth();
  if (session?.user?.kind === "user") redirect("/gestao");
  if (session?.user?.kind === "customer") redirect("/area-cliente");

  const { callbackUrl } = await searchParams;
  const next = safeInternalPath(callbackUrl, "");

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <LoginCard callbackUrl={next} />
    </main>
  );
}
