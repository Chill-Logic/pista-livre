import { redirect } from "next/navigation";
import { LoginCard } from "@/components/organisms/login-card";
import { auth } from "@/lib/auth";

export default async function LoginPage() {
  const session = await auth();
  if (session?.user) redirect("/gestao");

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <LoginCard />
    </main>
  );
}
