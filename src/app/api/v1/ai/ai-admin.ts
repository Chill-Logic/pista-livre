import { ForbiddenError } from "@/core/shared/errors";
import { requireBearerStaff } from "@/lib/api-v1";

/** ADMIN only (403 for agents): permissions, apps and the audit are the admin's. */
export async function requireAdmin(req: Request) {
  const staff = await requireBearerStaff(req);
  if (staff.role !== "ADMIN") throw new ForbiddenError("Só administradores gerenciam a IA");
  return staff;
}

/** The MCP endpoint people connect their AI to. */
export { MCP_RESOURCE as MCP_URL } from "@/lib/oauth/http";
