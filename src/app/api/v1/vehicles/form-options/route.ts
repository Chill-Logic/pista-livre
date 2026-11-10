import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/vehicles/form-options → what the vehicle form needs: types,
 * categories (scoped by type), brands + models (creatable comboboxes —
 * find-or-create by slug on save), years already registered and `readDocument`
 * ("Preencher pelo documento" is available: AI integration on Anthropic).
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const [types, categories, brands, models, years, readDocument] = await Promise.all([
    container.vehicleTypes.list(),
    container.categories.list(),
    container.brands.list(),
    container.models.list(),
    container.vehicles.listYears(),
    container.vehicleDocuments.isEnabled(),
  ]);
  return NextResponse.json({
    types: types.map(({ id, name, slug }) => ({ id, name, slug })),
    categories: categories.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      typeId: c.type.id,
    })),
    brands: brands.map(({ id, name }) => ({ id, name })),
    models: models.map((m) => ({ id: m.id, name: m.name, brandId: m.brand.id })),
    years,
    readDocument,
  });
});
