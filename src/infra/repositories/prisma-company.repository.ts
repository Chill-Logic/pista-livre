import { Prisma, type PrismaClient, type Company as Row } from "@prisma/client";
import { ConflictError } from "@/core/shared/errors";
import type {
  Company,
  UpdateCompanyInput,
} from "@/core/companies/company.entity";
import type { CompanyRepository } from "@/core/companies/company.repository";

function toEntity(row: Row): Company {
  return {
    id: row.id,
    slug: row.slug,
    document: row.document,
    legalName: row.legalName,
    tradeName: row.tradeName,
    representative: row.representative,
    email: row.email,
    phone: row.phone,
    whatsapp: row.whatsapp,
    pixKey: row.pixKey,
    addressLine: row.addressLine,
    addressNumber: row.addressNumber,
    neighborhood: row.neighborhood,
    complement: row.complement,
    city: row.city,
    state: row.state,
    zip: row.zip,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PrismaCompanyRepository implements CompanyRepository {
  constructor(private readonly db: PrismaClient) {}

  async getCurrent(): Promise<Company | null> {
    const row = await this.db.company.findFirst({
      orderBy: { createdAt: "asc" },
    });
    return row ? toEntity(row) : null;
  }

  async findBySlug(slug: string): Promise<Company | null> {
    const row = await this.db.company.findUnique({ where: { slug } });
    return row ? toEntity(row) : null;
  }

  async update(id: string, data: UpdateCompanyInput): Promise<Company> {
    try {
      const row = await this.db.company.update({ where: { id }, data });
      return toEntity(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictError("Já existe uma empresa com esse CNPJ");
      }
      throw error;
    }
  }
}
