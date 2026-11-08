import { container } from "@/infra/container";
import {
  proposalRecipientName,
  type Proposal,
} from "@/core/proposals/proposal.entity";
import type { Document } from "@/core/documents/document.entity";
import type { Lead } from "@/core/crm/lead.entity";
import type { Vehicle } from "@/core/vehicles/vehicle.entity";
import { toDocumentDto } from "../document-dto";

/** Documents, leads and vehicles of a batch of proposals, looked up once. */
export async function proposalRefs(proposals: Proposal[]) {
  const ids = <T>(pick: (p: Proposal) => T | null) => [
    ...new Set(proposals.map(pick).filter((id): id is T => !!id)),
  ];
  const [documents, leads, vehicles] = await Promise.all([
    container.documents.byIds(ids((p) => p.documentId)),
    container.crm.leadsByIds(ids((p) => p.leadId)),
    container.vehicles.byIds(ids((p) => p.vehicleId)),
  ]);
  return {
    documents: new Map(documents.map((d) => [d.id, d])),
    leads: new Map(leads.map((l) => [l.id, l])),
    vehicles: new Map(vehicles.map((v) => [v.id, v])),
  };
}

type Refs = Awaited<ReturnType<typeof proposalRefs>>;

/** A proposal as the list shows it. `lead` null = AVULSA (outside the funnel). */
export function toProposalItem(p: Proposal, refs: Refs) {
  const doc: Document | undefined = p.documentId
    ? refs.documents.get(p.documentId)
    : undefined;
  const lead: Lead | undefined = p.leadId ? refs.leads.get(p.leadId) : undefined;
  const vehicle: Vehicle | undefined = p.vehicleId
    ? refs.vehicles.get(p.vehicleId)
    : undefined;
  return {
    id: p.id,
    status: p.status,
    rejectionReason: p.rejectionReason,
    recipient: {
      name: proposalRecipientName(p),
      phone: p.recipientPhone,
      email: p.recipientEmail,
    },
    lead: lead ? { id: lead.id, name: lead.name, status: lead.status } : null,
    vehicle: vehicle
      ? {
          id: vehicle.id,
          plate: vehicle.plate,
          label: `${vehicle.brand.name} ${vehicle.model.name} ${vehicle.year}`,
        }
      : null,
    document: doc ? toDocumentDto(doc) : null,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}
