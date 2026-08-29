import { NotFoundError } from "../shared/errors";
import type { EventBus } from "../ports/event-bus.port";
import type { Page } from "../shared/pagination";
import {
  createCustomerSchema,
  listCustomersSchema,
  updateCnhSchema,
  type CreateCustomerInput,
  type ListCustomersInput,
  type UpdateCnhInput,
} from "./customer.dto";
import type { Customer } from "./customer.entity";
import type { CustomerRepository } from "./customer.repository";

/**
 * Customer use cases. Depends only on ports. Uniqueness of email/document is
 * enforced by the database and mapped to ConflictError in the repository.
 */
export class CustomerService {
  constructor(
    private readonly repo: CustomerRepository,
    private readonly events: EventBus,
  ) {}

  async create(input: CreateCustomerInput): Promise<Customer> {
    const data = createCustomerSchema.parse(input);
    const customer = await this.repo.create(data);

    this.events.publish({
      type: "customer.created",
      payload: { id: customer.id, name: customer.name },
    });

    return customer;
  }

  async update(id: string, input: CreateCustomerInput): Promise<Customer> {
    const data = createCustomerSchema.parse(input);
    await this.getById(id); // 404 if missing
    return this.repo.update(id, data);
  }

  /** Captures/updates CNH data (contract flow). */
  async updateCnh(id: string, input: UpdateCnhInput): Promise<Customer> {
    const data = updateCnhSchema.parse(input);
    await this.getById(id); // 404 if missing
    return this.repo.updateCnh(id, data);
  }

  async delete(id: string): Promise<void> {
    await this.getById(id); // 404 if missing
    await this.repo.delete(id);
  }

  async getById(id: string): Promise<Customer> {
    const customer = await this.repo.findById(id);
    if (!customer) throw new NotFoundError("Customer", id);
    return customer;
  }

  byIds(ids: string[]): Promise<Customer[]> {
    return this.repo.findByIds(ids);
  }

  async list(input: ListCustomersInput): Promise<Page<Customer>> {
    const filter = listCustomersSchema.parse(input);
    return this.repo.list(filter);
  }
}
