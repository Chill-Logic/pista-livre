import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

export interface CustomerSession {
  id: string;
  name: string;
  email: string;
}

/** Current portal customer, or null if the session isn't a customer one. */
export async function getCustomer(): Promise<CustomerSession | null> {
  const session = await auth();
  if (!session?.user || session.user.kind !== "customer") return null;
  return {
    id: session.user.id,
    name: session.user.name ?? session.user.email ?? "Cliente",
    email: session.user.email ?? "",
  };
}

/**
 * Guard for the customer area: returns the customer or redirects. The middleware
 * already blocks non-customers, so this is a defensive fallback to the unified
 * login (with the customer's target as callbackUrl).
 */
export async function requireCustomer(): Promise<CustomerSession> {
  const customer = await getCustomer();
  if (!customer) redirect("/area-cliente/entrar");
  return customer;
}
