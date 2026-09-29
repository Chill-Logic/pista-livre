import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Input } from "@/components/atoms/input";
import { CustomersInfiniteList } from "@/components/organisms/customers-infinite-list";
import { AsaasOnlyCustomers } from "@/components/organisms/asaas-only-customers";
import { ReconcilableCustomersAlert } from "@/components/organisms/reconcilable-customers-alert";
import { container } from "@/infra/container";
import { CUSTOMERS_PAGE_SIZE } from "@/core/customers/customer.entity";
import type { AsaasCustomerRef } from "@/core/ports/payment-read.port";
import type { ReconcilableMatch } from "@/core/payments/billing.service";
import { onlyDigits } from "@/lib/masks";

const TEST_FILTERS = [
  { value: "real", label: "Reais" },
  { value: "all", label: "Todos" },
  { value: "test", label: "Teste" },
] as const;

// Cadastro x cliente. O padrão mostra os DOIS de propósito: o cadastro é criado
// justamente para tocar o negócio adiante, e sumir da lista logo depois de
// criado seria a pior hora. O badge é quem diz o que a pessoa é.
const STATUS_FILTERS = [
  { value: "all", label: "Todos" },
  { value: "active", label: "Clientes" },
  { value: "prospect", label: "Cadastros" },
] as const;

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string; filter?: string; status?: string }>;
}) {
  const { search, filter, status } = await searchParams;
  const testFilter: "all" | "real" | "test" =
    filter === "all" || filter === "test" ? filter : "real";
  const statusFilter: "all" | "active" | "prospect" =
    status === "active" || status === "prospect" ? status : "all";

  const page = await container.customers.list({
    search: search || undefined,
    testFilter,
    statusFilter,
    page: 1,
    pageSize: CUSTOMERS_PAGE_SIZE,
  });

  // Read-through do Asaas para marcar presença (só aqui / só lá / em ambos).
  // Se o Asaas estiver indisponível/desconfigurado, a lista local ainda funciona.
  let asaasById: Record<string, string> = {};
  let asaasOnly: AsaasCustomerRef[] = [];
  let reconcilable: ReconcilableMatch[] = [];
  try {
    const dir = await container.billing.getAsaasDirectory();
    asaasById = Object.fromEntries(
      dir.asaasCustomers.map((a) => [onlyDigits(a.document), a.id]),
    );
    asaasOnly = dir.asaasOnly;
    reconcilable = dir.reconcilable;
  } catch {
    // Asaas fora do ar: segue só com a base local.
  }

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
        {filter ? <input type="hidden" name="filter" value={filter} /> : null}
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <Button type="submit" variant="outline">
          Buscar
        </Button>
      </form>

      <div className="flex flex-wrap gap-4">
        <div className="flex gap-1">
          {TEST_FILTERS.map((f) => {
            const qs = new URLSearchParams();
            if (search) qs.set("search", search);
            if (f.value !== "real") qs.set("filter", f.value);
            if (statusFilter !== "all") qs.set("status", statusFilter);
            const href = qs.toString()
              ? `/gestao/clientes?${qs.toString()}`
              : "/gestao/clientes";
            return (
              <Button
                key={f.value}
                asChild
                size="sm"
                variant={testFilter === f.value ? "default" : "outline"}
              >
                <Link href={href}>{f.label}</Link>
              </Button>
            );
          })}
        </div>
        <div className="flex gap-1">
          {STATUS_FILTERS.map((f) => {
            const qs = new URLSearchParams();
            if (search) qs.set("search", search);
            if (testFilter !== "real") qs.set("filter", testFilter);
            if (f.value !== "all") qs.set("status", f.value);
            const href = qs.toString()
              ? `/gestao/clientes?${qs.toString()}`
              : "/gestao/clientes";
            return (
              <Button
                key={f.value}
                asChild
                size="sm"
                variant={statusFilter === f.value ? "default" : "outline"}
              >
                <Link href={href}>{f.label}</Link>
              </Button>
            );
          })}
        </div>
      </div>

      <ReconcilableCustomersAlert matches={reconcilable} />

      <AsaasOnlyCustomers customers={asaasOnly} />

      <CustomersInfiniteList
        key={`${search ?? ""}:${testFilter}:${statusFilter}`}
        initialItems={page.items}
        initialHasMore={page.page < page.totalPages}
        filters={{ search, testFilter, statusFilter }}
        asaasById={asaasById}
      />
    </div>
  );
}
