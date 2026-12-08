import { extname } from "node:path";
import { container } from "@/infra/container";
import { getStaff } from "@/lib/staff-auth";
import { getCustomer } from "@/lib/customer-auth";
import { toErrorResponse } from "@/lib/http";
import { getBearer, preflight, withCors } from "@/lib/api-v1";
import { UnauthorizedError } from "@/core/shared/errors";
import type { Document } from "@/core/documents/document.entity";

const CONTENT_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".txt": "text/plain; charset=utf-8",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/**
 * Whether a portal customer may read a document. The bucket is polymorphic, so
 * we authorize per owner type: their own customer docs, docs on their rentals,
 * the CRLV of a vehicle they rent, and inspections/maintenances tied to their
 * rental (or that they performed). Supplier docs are staff-only. Lookups that
 * 404 (a stale link) resolve to "no access" rather than throwing.
 */
async function customerCanRead(
  doc: Document,
  customerId: string,
): Promise<boolean> {
  const rentalBelongs = async (rentalId: string | null): Promise<boolean> => {
    if (!rentalId) return false;
    try {
      const rental = await container.rentals.getById(rentalId);
      return rental.customer.id === customerId;
    } catch {
      return false;
    }
  };

  try {
    switch (doc.ownerType) {
      case "CUSTOMER":
        return doc.ownerId === customerId;
      case "RENTAL":
        return rentalBelongs(doc.ownerId);
      case "VEHICLE": {
        // CRLV etc. are visible on the customer's rental of that vehicle.
        const rentals = await container.rentals.listByCustomer(customerId);
        return rentals.some((r) => r.vehicle.id === doc.ownerId);
      }
      case "INSPECTION": {
        const inspection = await container.inspections.getById(doc.ownerId);
        if (inspection.performedByCustomerId === customerId) return true;
        return rentalBelongs(inspection.rentalId);
      }
      case "MAINTENANCE": {
        const maintenance = await container.maintenances.getById(doc.ownerId);
        if (maintenance.performedByCustomerId === customerId) return true;
        return rentalBelongs(maintenance.rentalId);
      }
      case "MAINTENANCE_REQUEST": {
        // Foto do painel do pedido que ele fez ou que é da locação dele.
        const request = await container.maintenanceRequests.getById(doc.ownerId);
        if (request.requestedByCustomerId === customerId) return true;
        return request.customerId === customerId && rentalBelongs(request.rentalId);
      }
      case "REIMBURSEMENT": {
        // Comprovante que o próprio cliente anexou ao pedido de reembolso.
        const request = await container.reimbursements.getById(doc.ownerId);
        return request?.customerId === customerId;
      }
      case "PAYMENT": {
        // Comprovante/recibo de uma cobrança: o cliente vê os da própria
        // cobrança (direta ou via locação dele).
        const payment = await container.billing.findPaymentById(doc.ownerId);
        if (!payment) return false;
        if (payment.customerId === customerId) return true;
        return rentalBelongs(payment.rentalId);
      }
      case "CUSTOMER_DEBT": {
        // Termo de acordo/orçamento do débito DELE: o cliente vê os seus.
        const debt = await container.customerDebts.findById(doc.ownerId);
        return debt?.customerId === customerId;
      }
      case "SUPPLIER":
      // Papéis de quem trabalha na empresa e dos parceiros: internos.
      case "USER":
      case "PARTNER":
      // Dívida da empresa é assunto interno: o cliente nunca vê, nem quando o
      // credor é ele (o comprovante é nosso, não dele).
      case "DEBT":
      case "DEBT_PAYMENT":
      // Despesa da operação: comprovante interno.
      case "EXPENSE":
      // Nota interna da equipe: o cliente nunca vê.
      case "NOTE":
        return false;
    }
  } catch {
    return false;
  }
  return false;
}

// The SPA (pistalivre-webapp) fetches files cross-origin with its Bearer.
export const OPTIONS = preflight;

/** Session cookie (Next pages) or the SPA's Bearer — same two realms. */
async function identify(req: Request) {
  const [staff, customer] = await Promise.all([getStaff(), getCustomer()]);
  if (staff || customer) return { staff, customer };
  const bearer = await getBearer(req);
  return {
    staff: bearer?.kind === "user" ? bearer : null,
    customer: bearer?.kind === "customer" ? bearer : null,
  };
}

// Streams stored files behind auth (never served as public static assets), and
// authorizes access: staff read anything; a customer reads only their own docs.
export async function GET(
  req: Request,
  ctx: { params: Promise<{ key: string[] }> },
) {
  return withCors(req, await serveFile(req, ctx));
}

async function serveFile(
  req: Request,
  { params }: { params: Promise<{ key: string[] }> },
): Promise<Response> {
  try {
    const { staff, customer } = await identify(req);
    if (!staff && !customer) {
      throw new UnauthorizedError("Authentication required");
    }

    const { key } = await params;
    const storageKey = key.join("/");

    // Customers are restricted to documents they own; staff are not.
    if (!staff && customer) {
      const doc = await container.documents.findByStorageKey(storageKey);
      if (!doc || !(await customerCanRead(doc, customer.id))) {
        // Don't distinguish "not found" from "not yours".
        return new Response("Not found", { status: 404 });
      }
    }

    const bytes = await container.documents.readFile(storageKey);
    if (!bytes) {
      return new Response("Not found", { status: 404 });
    }

    const contentType =
      CONTENT_TYPES[extname(storageKey).toLowerCase()] ??
      "application/octet-stream";

    // ?dl=1 forces a download; ?name= sets the filename shown to the user.
    const url = new URL(req.url);
    const download = url.searchParams.get("dl") === "1";
    const rawName = url.searchParams.get("name");
    const disposition = download
      ? `attachment${rawName ? `; filename="${sanitizeFilename(rawName)}"` : ""}`
      : "inline";

    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": disposition,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

function sanitizeFilename(name: string): string {
  return name.replace(/["\r\n\\]/g, "").slice(0, 200);
}
