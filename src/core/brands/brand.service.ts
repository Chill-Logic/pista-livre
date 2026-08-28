import type { Brand } from "./brand.entity";
import type { BrandRepository } from "./brand.repository";

export class BrandService {
  constructor(private readonly repo: BrandRepository) {}

  list(): Promise<Brand[]> {
    return this.repo.listAll();
  }
}
