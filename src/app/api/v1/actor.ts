import { container } from "@/infra/container";

/**
 * Display name of who did something (vistoria/manutenção): the staff user or
 * the portal customer. null when neither is set or the record is gone (a
 * deleted user must not 404 the whole detail).
 */
export async function actorName(refs: {
  userId: string | null;
  customerId: string | null;
}): Promise<string | null> {
  try {
    if (refs.customerId) return (await container.customers.getById(refs.customerId)).name;
    if (refs.userId) return (await container.users.getById(refs.userId)).name;
  } catch {
    // removed since — show nothing rather than fail
  }
  return null;
}
