import { container } from "@/infra/container";
import { getStaff } from "@/lib/staff-auth";
import { toErrorResponse } from "@/lib/http";
import { UnauthorizedError } from "@/core/shared/errors";

// Fleet datasheet is an internal (gestão) document — staff only.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const staff = await getStaff();
    if (!staff) throw new UnauthorizedError("Apenas usuários da gestão");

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
