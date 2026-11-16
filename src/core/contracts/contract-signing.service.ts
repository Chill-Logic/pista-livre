import type { CustomerService } from "../customers/customer.service";
import type { CrmService } from "../crm/crm.service";
import type { RentalService } from "../rentals/rental.service";
import { canTransition } from "../rentals/rental.entity";
import type { ContractRepository } from "./contract.repository";

/**
 * O que acontece QUANDO UM CONTRATO É ASSINADO — o único ponto do sistema que
 * decide "fechou negócio".
 *
 * Antes, o funil era fechado ao criar o cliente, o que acontece obrigatoriamente
 * ANTES da assinatura (o contrato qualifica as partes, então precisa do
 * cadastro). Resultado: lead que nunca assinou entrava como ganho. Aqui a ordem
 * fica certa — cadastro é dado, assinatura é o evento comercial.
 *
 * Percorre um elo por vez: documento → contrato → locação → cliente → lead.
 * Documento assinado que não é contrato (um termo avulso, por exemplo) não faz
 * nada — sai no primeiro passo.
 */
export class ContractSigningService {
  constructor(
    private readonly contracts: ContractRepository,
    private readonly rentals: RentalService,
    private readonly customers: CustomerService,
    private readonly crm: CrmService,
  ) {}

  /**
   * Idempotente de ponta a ponta: a mesma assinatura pode chegar pelo webhook e
   * pela confirmação manual, e cada passo já checa se não é redundante.
   */
  async onDocumentSigned(
    documentId: string,
    signedAt: Date,
    userId?: string | null,
  ): Promise<void> {
    const contract = await this.contracts.findByDocumentId(documentId);
    if (!contract) return; // documento assinado que não é contrato

    if (contract.status !== "SIGNED") {
      await this.contracts.markSigned(contract.id, signedAt);
    }
    // Reissued: the previous contract of the same kind stops being in force.
    await this.contracts.revokePreviousOfSameKind(contract, signedAt);

    const rental = await this.rentals.getById(contract.rentalId);

    // A locação anda pra SIGNED; daí segue o fluxo que já existe (caução →
    // entrega → ativa). Se já passou desse ponto, não volta.
    if (canTransition(rental.status, "SIGNED") && rental.status !== "SIGNED") {
      await this.rentals.changeStatus(rental.id, { status: "SIGNED" });
    }

    await this.customers.activate(rental.customer.id);
    await this.crm.markWonByContract(rental.customer.id, userId);
  }
}
