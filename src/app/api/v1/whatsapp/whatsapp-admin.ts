import { container } from "@/infra/container";
import { requestMeta } from "@/lib/oauth/http";
import { requireAdmin } from "../ai/ai-admin";

/** ADMIN only, and every change is audited (channel `admin`, method `whatsapp.*`). */
export async function whatsappAdmin(req: Request) {
  const admin = await requireAdmin(req);
  const audit = (method: string, input?: unknown) =>
    container.aiPermissions.audit({
      channel: "admin", method: `whatsapp.${method}`, userId: admin.id, ...requestMeta(req),
      ...(input === undefined ? {} : { input }), ok: true,
    });
  return { admin, audit };
}
