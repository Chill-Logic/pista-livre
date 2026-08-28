import type { Category } from "./category.entity";
import type { CategoryRepository } from "./category.repository";

export class CategoryService {
  constructor(private readonly repo: CategoryRepository) {}

  list(): Promise<Category[]> {
    return this.repo.listAll();
  }
}
