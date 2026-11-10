import { NotFoundError, ValidationError } from "../shared/errors";
import { supplierSchema, type SupplierInput } from "./supplier.dto";
import type {
  LinkWithSupplier,
  LinkWithVehicle,
  Supplier,
} from "./supplier.entity";
import type { PaymentCardService } from "../payment-cards/payment-card.service";
import type { SupplierRepository } from "./supplier.repository";

/** Suppliers + vehicle links use cases. */
export class SupplierService {
  constructor(
    private readonly repo: SupplierRepository,
    private readonly cards: PaymentCardService,
  ) {}

  list(): Promise<Supplier[]> {
    return this.repo.list();
  }

  async getById(id: string): Promise<Supplier> {
    const s = await this.repo.findById(id);
    if (!s) throw new NotFoundError("Supplier", id);
    return s;
  }

  async create(input: SupplierInput): Promise<Supplier> {
    const data = supplierSchema.parse(input);
    await this.cards.assertUsable(data.paymentCardId);
    return this.repo.create(data);
  }

  async update(id: string, input: SupplierInput): Promise<Supplier> {
    await this.getById(id);
    const data = supplierSchema.parse(input);
    await this.cards.assertUsable(data.paymentCardId);
    return this.repo.update(id, data);
  }

  async delete(id: string): Promise<void> {
    await this.getById(id);
    await this.repo.delete(id);
  }

  linksBySupplier(supplierId: string): Promise<LinkWithVehicle[]> {
    return this.repo.listLinksBySupplier(supplierId);
  }

  linksByVehicle(vehicleId: string): Promise<LinkWithSupplier[]> {
    return this.repo.listLinksByVehicle(vehicleId);
  }

  async link(
    supplierId: string,
    vehicleId: string,
    monthlyAmount: number,
  ): Promise<void> {
    if (!vehicleId) throw new ValidationError("Veículo é obrigatório");
    if (monthlyAmount < 0) throw new ValidationError("Valor inválido");
    await this.repo.upsertLink(supplierId, vehicleId, monthlyAmount);
  }

  unlink(supplierId: string, vehicleId: string): Promise<void> {
    return this.repo.removeLink(supplierId, vehicleId);
  }

  /** Propagate a value to all or some of the supplier's linked vehicles. */
  async propagate(
    supplierId: string,
    vehicleIds: string[],
    monthlyAmount: number,
  ): Promise<void> {
    if (monthlyAmount < 0) throw new ValidationError("Valor inválido");
    if (vehicleIds.length === 0) return;
    await this.repo.setAmountForVehicles(supplierId, vehicleIds, monthlyAmount);
  }
}
