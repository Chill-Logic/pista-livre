import { NotFoundError, ValidationError } from "../shared/errors";
import { onlyDigits } from "../shared/cpf";
import type { EventBus } from "../ports/event-bus.port";
import type { PasswordHasher } from "../ports/password-hasher.port";
import type { Page } from "../shared/pagination";
import {
  createCustomerSchema,
  listCustomersSchema,
  updateCnhSchema,
  type CreateCustomerInput,
  type ListCustomersInput,
  type UpdateCnhInput,
} from "./customer.dto";
import { DEFAULT_NATIONALITY, type Customer } from "./customer.entity";
import type { CustomerRepository } from "./customer.repository";

/** Identity returned to the auth layer after a successful portal login. */
export interface CustomerIdentity {
  id: string;
  name: string;
  email: string;
}

/**
 * Customer use cases. Depends only on ports. Uniqueness of email/document is
 * enforced by the database and mapped to ConflictError in the repository.
 */
export class CustomerService {
  constructor(
    private readonly repo: CustomerRepository,
    private readonly events: EventBus,
    private readonly hasher: PasswordHasher,
  ) {}

  /**
   * Customer-portal login by e-mail OR CPF. The initial password is the CPF on
   * file (digits); once the customer sets one, only the stored hash is checked.
   */
  async login(
    identifier: string,
    password: string,
  ): Promise<CustomerIdentity | null> {
    const creds = await this.repo.findCredentialsByIdentifier(identifier ?? "");
    if (!creds) return null;

    const ok = creds.passwordHash
      ? await this.hasher.compare(password, creds.passwordHash)
      : onlyDigits(password) === onlyDigits(creds.document);
    if (!ok) return null;

    await this.repo.recordLogin(creds.id);
    return { id: creds.id, name: creds.name, email: creds.email };
  }

  /** Change the portal password (current may be the stored hash or the CPF). */
  async changePassword(input: {
    customerId: string;
    currentPassword: string;
    newPassword: string;
  }): Promise<void> {
    if (input.newPassword.length < 6) {
      throw new ValidationError("A nova senha deve ter ao menos 6 caracteres");
    }
    const customer = await this.getById(input.customerId); // 404 if missing
    const hash = await this.repo.getPasswordHash(input.customerId);

    const currentOk = hash
      ? await this.hasher.compare(input.currentPassword, hash)
      : onlyDigits(input.currentPassword) === onlyDigits(customer.document);
    if (!currentOk) throw new ValidationError("Senha atual incorreta");

    const newHash = await this.hasher.hash(input.newPassword);
    await this.repo.updatePasswordHash(input.customerId, newHash);
  }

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

  /** Link an existing local customer to an Asaas customer (same person). */
  async linkAsaasCustomer(id: string, asaasCustomerId: string): Promise<void> {
    if (!asaasCustomerId) throw new ValidationError("Asaas customer ausente");
    await this.getById(id); // 404 if missing
    await this.repo.setAsaasCustomerId(id, asaasCustomerId);
  }

  /** Toggle whether this customer's charges count in inadimplência metrics. */
  async setExcludeFromMetrics(id: string, value: boolean): Promise<void> {
    await this.getById(id); // 404 if missing
    await this.repo.setExcludeFromMetrics(id, value);
  }

  /**
   * Cadastro vira CLIENTE. Chamado quando um contrato dele é assinado e quando
   * uma locação dele fica ativa (locação retroativa nunca teve contrato aqui).
   * Idempotente — a assinatura pode chegar duas vezes (webhook + confirmação
   * manual), e reativar um cliente que já é cliente não pode fazer nada.
   */
  async activate(id: string): Promise<void> {
    const customer = await this.getById(id);
    if (customer.status === "ACTIVE") return;
    await this.repo.setStatus(id, "ACTIVE");
  }

  async setTest(id: string, value: boolean): Promise<void> {
    await this.getById(id); // 404 if missing
    await this.repo.setTest(id, value);
  }

  /**
   * Create a local customer from an Asaas one that only exists there. A stub
   * with the data Asaas has (name/CPF/e-mail/telefone); the rest is filled in by
   * editing later. Already linked on creation.
   */
  async importFromAsaas(data: {
    name: string;
    document: string;
    email: string | null;
    phone: string | null;
    asaasCustomerId: string;
  }): Promise<Customer> {
    if (!data.asaasCustomerId) {
      throw new ValidationError("Asaas customer ausente");
    }
    const customer = await this.repo.create({
      name: data.name,
      email: data.email ?? "",
      phone: data.phone ?? "",
      document: data.document,
      nationality: DEFAULT_NATIONALITY,
      maritalStatus: null,
      profession: null,
      birthDate: null,
      rg: null,
      emergencyContactName: null,
      emergencyContactRelation: null,
      emergencyContactPhone: null,
      emergencyContactEmail: null,
      addressLine: null,
      addressNumber: null,
      neighborhood: null,
      complement: null,
      city: null,
      state: null,
      zip: null,
    });
    await this.repo.setAsaasCustomerId(customer.id, data.asaasCustomerId);
    // Quem já está no Asaas é cliente de verdade (tem cobrança lá) — importar
    // não é cadastrar um prospect.
    await this.repo.setStatus(customer.id, "ACTIVE");

    this.events.publish({
      type: "customer.created",
      payload: { id: customer.id, name: customer.name },
    });

    return customer;
  }

  async delete(id: string): Promise<void> {
    await this.getById(id); // 404 if missing
    await this.repo.delete(id);
  }

  /** Lookup por CPF (dígitos) — usado para não duplicar cliente no cadastro
   *  público do questionário: mesmo CPF = mesma pessoa voltando. */
  findByDocument(document: string): Promise<Customer | null> {
    const digits = onlyDigits(document ?? "");
    if (digits.length !== 11) return Promise.resolve(null);
    return this.repo.findByDocument(digits);
  }

  async getById(id: string): Promise<Customer> {
    const customer = await this.repo.findById(id);
    if (!customer) throw new NotFoundError("Customer", id);
    return customer;
  }

  byIds(ids: string[]): Promise<Customer[]> {
    return this.repo.findByIds(ids);
  }

  touchLastSeen(id: string): Promise<void> {
    return this.repo.touchLastSeen(id);
  }

  async list(input: ListCustomersInput): Promise<Page<Customer>> {
    const filter = listCustomersSchema.parse(input);
    return this.repo.list(filter);
  }

  /**
   * Todos os clientes, para preencher seletor (signatário, cobrança avulsa…).
   * `list` teto em 100 por página, e truncar um seletor é pior do que uma
   * consulta a mais: o cliente que falta obriga o operador a digitar tudo de
   * novo — inclusive o CPF, que é onde o erro dói.
   */
  async listAll(): Promise<Customer[]> {
    const pageSize = 100; // teto do schema
    const first = await this.list({ page: 1, pageSize });
    const items = [...first.items];
    for (let page = 2; page <= first.totalPages; page++) {
      const next = await this.list({ page, pageSize });
      items.push(...next.items);
    }
    return items;
  }
}
