/**
 * The catalogue of domain events. Services publish these through the EventBus
 * port; adapters (e.g. the Socket.io bridge) decide how to deliver them. The
 * domain has no idea WebSockets exist.
 */
export type DomainEvent =
  | { type: "vehicle.created"; payload: { id: string; plate: string } }
  | { type: "customer.created"; payload: { id: string; name: string } }
  | {
      type: "vehicle.status_changed";
      payload: { id: string; plate: string; status: string };
    }
  | { type: "rental.created"; payload: { id: string; code: string } }
  /** The periodicity in force today changed (weekly → monthly…). */
  | { type: "rental.period_changed"; payload: { id: string; code: string; ratePeriod: string } }
  | {
      type: "rental.status_changed";
      payload: { id: string; code: string; status: string };
    }
  | {
      type: "payment.created";
      payload: {
        rentalId: string | null;
        paymentId: string;
        customerId: string | null;
      };
    }
  | {
      type: "payment.updated";
      payload: {
        rentalId: string | null;
        paymentId: string;
        status: string;
        customerId: string | null;
      };
    }
  | {
      type: "payment.deleted";
      payload: {
        rentalId: string | null;
        paymentId: string;
        customerId: string | null;
      };
    }
  | {
      /**
       * Pedido de assinatura mudou de estado (enviado, assinado, recusado…).
       * Sem `customerId`: o portal do cliente ainda não mostra assinaturas, e
       * o evento carrega só o que a tela da gestão precisa para se atualizar.
       */
      type: "signature.updated";
      payload: {
        requestId: string;
        documentId: string;
        status: string;
      };
    }
  | {
      type: "maintenance_request.created";
      payload: { id: string; vehicleId: string; rentalId: string | null; customerId: string | null; origin: string };
    }
  | {
      /** The request and its photos are stored: the team is told now. */
      type: "maintenance_request.submitted";
      payload: { id: string; vehicleId: string; rentalId: string | null; customerId: string | null };
    }
  | {
      type: "maintenance_request.updated";
      payload: { id: string; vehicleId: string; rentalId: string | null; customerId: string | null; status: string };
    }
  | {
      type: "reimbursement.created";
      payload: { id: string; customerId: string; rentalId: string | null };
    }
  | {
      /** The customer finished sending the receipts (or the job gave up waiting): the team is told now. */
      type: "reimbursement.submitted";
      payload: { id: string; customerId: string; rentalId: string | null };
    }
  | {
      type: "reimbursement.updated";
      payload: {
        id: string;
        customerId: string;
        rentalId: string | null;
        status: string;
      };
    }
  | {
      type: "invoice.updated";
      payload: {
        invoiceId: string;
        status: string;
        rentalId: string | null;
        customerId: string | null;
      };
    }
  | {
      type: "transfer.updated";
      payload: { id: string; customerId: string | null; status: string };
    }
  | {
      // A bank account's balance likely changed (e.g. pix received on the Inter).
      type: "bank.updated";
      payload: { account: string };
    }
  | {
      type: "document.signed";
      payload: { documentId: string; rentalId: string | null };
    }
  | {
      /** Staff only: the contract text under review changed (editor, chat or MCP). */
      type: "contract_draft.updated";
      payload: {
        id: string;
        rentalId: string | null;
        templateId: string | null;
        partnerContractId: string | null;
        version: number;
        via: string;
      };
    }
  | {
      /** Staff only: a lead came in from outside (site, campaign link, questionnaire, proposal). */
      type: "lead.created";
      payload: { id: string; name: string; isTest: boolean };
    }
  | {
      /** Staff only: a lead sent their data and documents (questionnaire or pre-registration). */
      type: "lead.documents_submitted";
      payload: { id: string; name: string; isTest: boolean };
    }
  | {
      /** Staff only: a partner contract's terms or calculator changed (screen, chat or MCP). */
      type: "partner_contract.updated";
      payload: { id: string; partnerId: string; via: string };
    }
  | {
      /**
       * Staff only: a WhatsApp support ticket changed (new message, assumed,
       * closed…). No customerId on purpose: the customer's portal socket must
       * not get it.
       */
      type: "support.updated";
      payload: { ticketId: string; status: string };
    };

export type DomainEventType = DomainEvent["type"];
