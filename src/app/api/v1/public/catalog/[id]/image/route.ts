import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { NotFoundError } from "@/core/shared/errors";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/public/catalog/:id/image → the uploaded picture. Public: a
 * catalogue picture is meant to be seen (the staff screen and, later, the
 * public catalogue). The address changes with each upload (`?v=`), so it caches.
 */
export const GET = apiRoute<Ctx>(async (_req, { params }) => {
  const { id } = await params;
  const image = await container.catalog.readImage(id);
  if (!image) throw new NotFoundError("Item do catálogo", id);
  return new Response(new Uint8Array(image.body), {
    headers: {
      "Content-Type": image.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
});
