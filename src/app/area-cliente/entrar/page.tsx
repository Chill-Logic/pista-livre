import { redirect } from "next/navigation";
import { CustomerLoginCard } from "@/components/organisms/customer-login-card";
import { auth } from "@/lib/auth";
import { safeInternalPath } from "@/lib/safe-redirect";

export default async function CustomerLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const session = await auth();
  if (session?.user?.kind === "customer") redirect("/area-cliente");
  if (session?.user?.kind === "user") redirect("/gestao");

  const { callbackUrl } = await searchParams;
  const next = safeInternalPath(callbackUrl, "");

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <CustomerLoginCard callbackUrl={next} />
    </main>
  );
}
