import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import {
  activeRentalsByVehicle,
  currentMileageOf,
  toVehicleDto,
} from "../vehicle-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/vehicles/:id → the list item + km, active rental and documents.
 * Document `url` is the authenticated `/api/files/...` route (accepts Bearer).
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const vehicle = await container.vehicles.getById(id); // 404 if missing

    const [currentMileage, rentals, documents] = await Promise.all([
      currentMileageOf(id),
      activeRentalsByVehicle([id]),
      container.documents.listByOwner("VEHICLE", id),
    ]);

    return NextResponse.json({
      ...toVehicleDto(vehicle),
      currentMileage,
      activeRental: rentals.get(id) ?? null,
      documents: documents.map((d) => ({
        id: d.id,
        category: d.category ? { name: d.category.name } : null,
        fileName: d.filename,
        contentType: d.contentType,
        size: d.size,
        url: d.url,
        createdAt: d.createdAt,
      })),
    });
  },
);
