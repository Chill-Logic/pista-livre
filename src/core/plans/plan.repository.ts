import type { Plan } from "./plan.entity";
import type { PlanData } from "./plan.dto";

export type CreatePlanData = PlanData & {
  slug: string;
  companyId: string | null;
};

export interface PlanRepository {
  create(data: CreatePlanData): Promise<Plan>;
  update(id: string, data: PlanData & { slug: string }): Promise<Plan>;
  findById(id: string): Promise<Plan | null>;
  /** Todos, inclusive inativos (tela de gestão). */
  listAll(): Promise<Plan[]>;
  /** Só os ativos, na ordem de exibição (questionário/proposta). */
  listActive(): Promise<Plan[]>;
  delete(id: string): Promise<void>;
  countAll(): Promise<number>;
}
