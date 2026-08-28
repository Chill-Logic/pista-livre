import { auth } from "@/lib/auth";
import { container } from "@/infra/container";
import { toErrorResponse } from "@/lib/http";
import { UnauthorizedError } from "@/core/shared/errors";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth();
    if (!session?.user) throw new UnauthorizedError("Authentication required");

    const { id } = await params;
    const pdf = await container.documents.generateVehicleDatasheet(id);

    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="datasheet-${id}.pdf"`,
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
