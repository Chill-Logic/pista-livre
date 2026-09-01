import { notFound } from "next/navigation";
import { container } from "@/infra/container";
import { requireCustomer } from "@/lib/customer-auth";
import { NotFoundError } from "@/core/shared/errors";
import type { Rental } from "@/core/rentals/rental.entity";
import { CustomerRentalContent } from "./rental-content";

export default async function CustomerRentalPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const customer = await requireCustomer();

  let rental: Rental;
  try {
    rental = await container.rentals.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  if (rental.customer.id !== customer.id) notFound(); // not yours → 404

  return (
    <CustomerRentalContent
      rental={rental}
      customerId={customer.id}
      interactive
    />
  );
}
