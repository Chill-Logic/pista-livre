import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/infra/db/prisma";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { visibleToWhere } from "@/lib/support/tickets";
import { statusFilter, toListItems } from "../support-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/support/tickets?status=open|waiting|human|bot|closed|all&q=&page=&pageSize=
 * → {items, total, counts}. Only what this person may see: unassigned tickets
 * and their own (someone else's assumed ticket is private to them — owner's
 * decision, 09/12); an ADMIN sees all (10/12), reading others' only. Waiting ones oldest-asked first; the rest newest first.
 * `q` = protocol, phone, WhatsApp name or customer name.
 */
export const GET = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const url = new URL(req.url);
  const status = url.searchParams.get("status") ?? "open";
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize")) || 30));
  const visible = visibleToWhere(staff);
  const digits = q.replace(/\D/g, "");
  const customerIds = q
    ? (
        await prisma.customer.findMany({
          where: { name: { contains: q, mode: "insensitive" } },
          select: { id: true },
          take: 50,
        })
      ).map((c) => c.id)
    : [];
  const search: Prisma.SupportTicketWhereInput | null = q
    ? {
        OR: [
          { protocol: { contains: q } },
          { contactName: { contains: q, mode: "insensitive" } },
          ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
          ...(customerIds.length ? [{ customerId: { in: customerIds } }] : []),
        ],
      }
    : null;
  const filter = statusFilter(status, staff.id);
  const where: Prisma.SupportTicketWhereInput = { AND: [visible, filter, ...(search ? [search] : [])] };
  const countFor = (key: string) =>
    prisma.supportTicket.count({ where: { AND: [visible, statusFilter(key, staff.id), ...(search ? [search] : [])] } });
  const [rows, total, waiting, human, bot, closed, open] = await Promise.all([
    prisma.supportTicket.findMany({
      where,
      orderBy: status === "waiting" ? [{ escalatedAt: "asc" }] : [{ lastMessageAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.supportTicket.count({ where }),
    countFor("waiting"),
    countFor("human"),
    countFor("bot"),
    countFor("closed"),
    countFor("open"),
  ]);
  return NextResponse.json({ items: await toListItems(rows), total, counts: { waiting, human, bot, closed, open } });
});
