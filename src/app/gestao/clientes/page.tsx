import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Input } from "@/components/atoms/input";
import { CustomersInfiniteList } from "@/components/organisms/customers-infinite-list";
import { container } from "@/infra/container";
import { CUSTOMERS_PAGE_SIZE } from "@/core/customers/customer.entity";

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string }>;
}) {
  const { search } = await searchParams;

  const page = await container.customers.list({
    search: search || undefined,
    page: 1,
    pageSize: CUSTOMERS_PAGE_SIZE,
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Clientes</h1>
        <Button asChild>
          <Link href="/gestao/clientes/novo">+ Novo cliente</Link>
        </Button>
      </div>

      <form className="flex gap-2">
        <Input
          name="search"
          defaultValue={search ?? ""}
          placeholder="Buscar por nome, documento, e-mail…"
          className="max-w-sm"
        />
        <Button type="submit" variant="outline">
          Buscar
        </Button>
      </form>

      <CustomersInfiniteList
        key={search ?? ""}
        initialItems={page.items}
        initialHasMore={page.page < page.totalPages}
        filters={{ search }}
      />
    </div>
  );
}
