import type { Model } from "./model.entity";
import type { ModelRepository } from "./model.repository";

export class ModelService {
  constructor(private readonly repo: ModelRepository) {}

  list(): Promise<Model[]> {
    return this.repo.listAll();
  }
}
