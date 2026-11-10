import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { ApiError, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toCatalogItemDto } from "../../../../catalog-dto";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string; variantId: string }> };

/** PUT /api/v1/catalog/:id/variants/:variantId/image (multipart `file`: PNG, JPG or WebP, ≤ 8 MB) → the item. */
export const PUT = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id, variantId } = await params;
  const form = await req.formData().catch(() => {
    throw new ApiError("VALIDATION_ERROR", 422, "Envie a imagem");
  });
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    throw new ApiError("VALIDATION_ERROR", 422, "Envie a imagem", { file: "Escolha a imagem" });
  }
  const item = await container.catalog.setVariantImage(id, variantId, {
    filename: file.name,
    contentType: file.type,
    body: Buffer.from(await file.arrayBuffer()),
  });
  return NextResponse.json(toCatalogItemDto(item));
});
