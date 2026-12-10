import { ValidationError } from "@/core/shared/errors";
import { assertAdmin } from "@/core/users/user-policy";
import { currentMonthKey, isMonthKey } from "@/core/shared/month";
import { requireBearerStaff } from "@/lib/api-v1";

/** ADMIN only (403 for agents) + the `?month=` asked (default: this month). */
export async function adminMonth(req: Request): Promise<string> {
  const staff = await requireBearerStaff(req);
  assertAdmin(staff, "Só administradores veem o uso da IA");
  const month = new URL(req.url).searchParams.get("month") || currentMonthKey();
  if (!isMonthKey(month)) {
    throw new ValidationError("Dados inválidos", { month: "Mês inválido" });
  }
  return month;
}
