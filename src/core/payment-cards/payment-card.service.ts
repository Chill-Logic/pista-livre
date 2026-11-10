import { ConflictError, NotFoundError, ValidationError } from "../shared/errors";
import type { UserRepository } from "../users/user.repository";
import { paymentCardSchema } from "./payment-card.dto";
import type { PaymentCard } from "./payment-card.entity";
import type { PaymentCardRepository } from "./payment-card.repository";

/**
 * The cards bills are paid with (Financeiro › Cartões). A card in use can't be
 * deleted — the history points at it: inactivate it instead.
 */
export class PaymentCardService {
  constructor(
    private readonly repo: PaymentCardRepository,
    private readonly users: UserRepository,
  ) {}

  list(): Promise<PaymentCard[]> {
    return this.repo.list();
  }

  async getById(id: string): Promise<PaymentCard> {
    const card = await this.repo.findById(id);
    if (!card) throw new NotFoundError("PaymentCard", id);
    return card;
  }

  async create(input: unknown): Promise<PaymentCard> {
    const values = paymentCardSchema.parse(input);
    await this.assertHolder(values.holderUserId);
    return this.repo.create(values);
  }

  async update(id: string, input: unknown): Promise<PaymentCard> {
    await this.getById(id);
    const values = paymentCardSchema.parse(input);
    await this.assertHolder(values.holderUserId);
    return this.repo.update(id, values);
  }

  async delete(id: string): Promise<void> {
    await this.getById(id);
    if ((await this.repo.usageCount(id)) > 0) {
      throw new ConflictError(
        "Este cartão já foi usado em contas. Para ele sair das opções, inative.",
      );
    }
    await this.repo.delete(id);
  }

  /** A card the cost/expense may point at (404-ish → 422 on the field). */
  async assertUsable(id: string | null, field = "paymentCardId"): Promise<void> {
    if (id && !(await this.repo.findById(id))) {
      throw new ValidationError("Dados inválidos", { [field]: "Cartão não encontrado" });
    }
  }

  private async assertHolder(userId: string | null): Promise<void> {
    if (userId && !(await this.users.findById(userId))) {
      throw new ValidationError("Dados inválidos", { holderUserId: "Pessoa não encontrada" });
    }
  }
}
