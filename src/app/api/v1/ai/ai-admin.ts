import { assertAdmin } from "@/core/users/user-policy";
import { requireBearerStaff } from "@/lib/api-v1";

/** ADMIN only (403 for agents): permissions, apps and the audit are the admin's. */
export async function requireAdmin(req: Request) {
  const staff = await requireBearerStaff(req);
  assertAdmin(staff, "Só administradores gerenciam a IA");
  return staff;
}

/** The MCP endpoint people connect their AI to. */
export { MCP_RESOURCE as MCP_URL } from "@/lib/oauth/http";
