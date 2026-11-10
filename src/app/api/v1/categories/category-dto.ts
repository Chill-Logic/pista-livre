import type { Category } from "@/core/categories/category.entity";
import type { CategoryWithUsage } from "@/core/categories/category.service";

export function toCategoryDto(category: Category | CategoryWithUsage) {
  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    type: { id: category.type.id, name: category.type.name, slug: category.type.slug },
    vehicleCount: "vehicleCount" in category ? category.vehicleCount : 0,
  };
}
