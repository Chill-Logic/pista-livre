import { isCnhValid } from "@/core/customers/customer.entity";
import { container } from "@/infra/container";

/**
 * Os condutores adicionais de uma locação, prontos para a tela e para o Livrinho
 * (mesma leitura nos dois — sem `next/*`, as ferramentas da IA importam daqui).
 */
export async function additionalDriversView(rentalId: string) {
  const rental = await container.rentals.getById(rentalId); // 404 if missing
  const ids = rental.additionalDrivers.map((d) => d.customerId);
  const customers = ids.length ? await container.customers.byIds(ids) : [];
  return rental.additionalDrivers.map((d) => {
    const c = customers.find((x) => x.id === d.customerId);
    return {
      id: d.id,
      startsAt: d.startsAt,
      feeAmount: d.feeAmount,
      feeStatus: d.feeStatus,
      feePaymentId: d.feePaymentId,
      feeAppliedAt: d.feeAppliedAt,
      feeWaivedAt: d.feeWaivedAt ?? null,
      createdAt: d.createdAt,
      customer: c
        ? {
            id: c.id,
            name: c.name,
            document: c.document,
            email: c.email,
            phone: c.phone,
            status: c.status,
            driverLicenseValidUntil: c.driverLicenseValidUntil
              ? new Date(c.driverLicenseValidUntil).toISOString().slice(0, 10)
              : null,
            cnhValid: isCnhValid(c),
          }
        : null,
    };
  });
}
