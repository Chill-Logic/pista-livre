import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RentalService } from "./rental.service";
import { VehicleService } from "../vehicles/vehicle.service";
import type { Rental, RentalStatus } from "./rental.entity";
import type { RentalRepository } from "./rental.repository";
import type { VehicleRepository } from "../vehicles/vehicle.repository";
import type { Vehicle, VehicleStatus } from "../vehicles/vehicle.entity";

type Mini = { id: string; code: string; status: RentalStatus; source: "SYSTEM" | "MANUAL"; vehicleId: string };

function setup(rentals: Mini[], vehicleStatus: VehicleStatus) {
  const vehicle = { id: "v1", plate: "ABC1D23", status: vehicleStatus } as Vehicle;
  const asRental = (r: Mini) =>
    ({ ...r, vehicle: { id: r.vehicleId }, customer: { id: "c1", name: "Fulano" } }) as unknown as Rental;
  const repo = {
    findById: async (id: string) => {
      const r = rentals.find((x) => x.id === id);
      return r ? asRental(r) : null;
    },
    delete: async (id: string) => {
      rentals.splice(rentals.findIndex((x) => x.id === id), 1);
    },
    findOpenByVehicle: async (vehicleId: string, statuses: readonly RentalStatus[], exceptId?: string) =>
      rentals
        .filter((r) => r.vehicleId === vehicleId && r.source === "SYSTEM" && statuses.includes(r.status) && r.id !== exceptId)
        .map(asRental),
  } as unknown as RentalRepository;
  const vehicles = {
    findById: async () => vehicle,
    updateStatus: async (_id: string, status: VehicleStatus) => {
      vehicle.status = status;
      return vehicle;
    },
  } as unknown as VehicleRepository;
  const events = { publish: () => undefined };
  const rentalService = new RentalService(repo, vehicles, events, async () => undefined);
  const vehicleService = new VehicleService(
    vehicles,
    {} as never,
    {} as never,
    {} as never,
    events,
    {} as never,
    (id) => rentalService.statusHeldByRental(id),
  );
  return { vehicle, rentalService, vehicleService };
}

describe("vehicle follows its rental", () => {
  it("deleting a rental frees its vehicle", async () => {
    const { vehicle, rentalService } = setup(
      [{ id: "r1", code: "LOC-1", status: "CONTRACT_PENDING", source: "SYSTEM", vehicleId: "v1" }],
      "IN_CONTRACTING",
    );
    await rentalService.delete("r1");
    assert.equal(vehicle.status, "AVAILABLE");
  });

  it("deleting one rental while another holds the vehicle follows the other", async () => {
    const { vehicle, rentalService } = setup(
      [
        { id: "r1", code: "LOC-1", status: "CANCELLED", source: "SYSTEM", vehicleId: "v1" },
        { id: "r2", code: "LOC-2", status: "ACTIVE", source: "SYSTEM", vehicleId: "v1" },
      ],
      "RENTED",
    );
    await rentalService.delete("r1");
    assert.equal(vehicle.status, "RENTED");
  });

  it("leaving maintenance goes back to the rental's status, not AVAILABLE", async () => {
    const { vehicle, vehicleService } = setup(
      [{ id: "r1", code: "LOC-1", status: "ACTIVE", source: "SYSTEM", vehicleId: "v1" }],
      "MAINTENANCE",
    );
    await vehicleService.changeStatus("v1", { status: "AVAILABLE" });
    assert.equal(vehicle.status, "RENTED");
  });

  it("leaving maintenance with no open rental is AVAILABLE", async () => {
    const { vehicle, vehicleService } = setup([], "MAINTENANCE");
    await vehicleService.changeStatus("v1", { status: "AVAILABLE" });
    assert.equal(vehicle.status, "AVAILABLE");
  });
});
