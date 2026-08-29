import { redirect } from "next/navigation";
import { LoginCard } from "@/components/organisms/login-card";
import { auth } from "@/lib/auth";
import { safeInternalPath } from "@/lib/safe-redirect";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const { callbackUrl } = await searchParams;
  const next = safeInternalPath(callbackUrl);

  // Already signed in? Skip the form and go straight to the destination.
  const session = await auth();
  if (session?.user) redirect(next);

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <LoginCard callbackUrl={next} />
    </main>
  );
}
