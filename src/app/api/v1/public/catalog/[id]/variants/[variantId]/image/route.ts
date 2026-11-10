import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { NotFoundError } from "@/core/shared/errors";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string; variantId: string }> };

/** GET /api/v1/public/catalog/:id/variants/:variantId/image → a colour's uploaded picture (public). */
export const GET = apiRoute<Ctx>(async (_req, { params }) => {
  const { id, variantId } = await params;
  const image = await container.catalog.readVariantImage(id, variantId);
  if (!image) throw new NotFoundError("Item do catálogo", variantId);
  return new Response(new Uint8Array(image.body), {
    headers: {
      "Content-Type": image.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
});
