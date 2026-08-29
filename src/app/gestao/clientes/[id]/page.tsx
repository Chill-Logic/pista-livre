import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { DocumentUploadDialog } from "@/components/organisms/document-upload-dialog";
import { DocumentsList } from "@/components/organisms/documents-list";
import { DeleteCustomerButton } from "@/components/molecules/delete-customer-button";
import { CustomerCnhForm } from "@/components/organisms/customer-cnh-form";
import { container } from "@/infra/container";
import { formatCalendarDate, formatDateTime } from "@/lib/format";
import { NotFoundError } from "@/core/shared/errors";
import {
  FILE_ACCEPT,
  type Document,
} from "@/core/documents/document.entity";
import { isCnhValid, type Customer } from "@/core/customers/customer.entity";

const DOCUMENT_ACCEPT = FILE_ACCEPT;

function fmtDate(date: Date | null): string {
  return date ? formatCalendarDate(date) : "—";
}
function dateInput(date: Date | null): string {
  return date ? new Date(date).toISOString().slice(0, 10) : "";
}

export default async function CustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let customer: Customer;
  try {
    customer = await container.customers.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const [documents, categories]: [Document[], { id: string; name: string }[]] =
    await Promise.all([
      container.documents.listByOwner("CUSTOMER", id),
      container.documentCategories.listForOwner("CUSTOMER"),
    ]);

  const info: [string, string][] = [
    ["E-mail", customer.email],
    ["Telefone", customer.phone],
    ["CPF", customer.document],
    ["Nacionalidade", customer.nationality ?? "—"],
    ["Estado civil", customer.maritalStatus ?? "—"],
    ["Profissão", customer.profession ?? "—"],
    ["RG", customer.rg ?? "—"],
    [
      "Endereço",
      [
        [customer.addressLine, customer.addressNumber]
          .filter(Boolean)
          .join(", "),
        customer.complement,
        customer.neighborhood,
        customer.city,
        customer.state,
        customer.zip,
      ]
        .filter(Boolean)
        .join(", ") || "—",
    ],
    [
      "Último acesso ao portal",
      customer.lastLoginAt ? formatDateTime(customer.lastLoginAt) : "nunca acessou",
    ],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="link" className="px-0 text-muted-foreground">
            <Link href="/gestao/clientes">← Clientes</Link>
          </Button>
          <h1 className="text-2xl font-bold">{customer.name}</h1>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline">
            <Link href={`/gestao/clientes/${id}/editar`}>Editar</Link>
          </Button>
          <DeleteCustomerButton customerId={id} customerName={customer.name} />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Dados</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {info.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>CNH</CardTitle>
          <CardDescription>
            {isCnhValid(customer)
              ? `Válida até ${fmtDate(customer.driverLicenseValidUntil)}.`
              : "Sem CNH válida — obrigatória para gerar contrato."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CustomerCnhForm
            customerId={id}
            defaultNumber={customer.driverLicense ?? ""}
            defaultIssued={dateInput(customer.driverLicenseIssuedAt)}
            defaultValid={dateInput(customer.driverLicenseValidUntil)}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Documentos</CardTitle>
          <DocumentUploadDialog
            ownerType="CUSTOMER"
            ownerId={id}
            categories={categories}
            accept={DOCUMENT_ACCEPT}
            buttonLabel="Anexar documentos"
          />
        </CardHeader>
        <CardContent>
          <DocumentsList
            documents={documents}
            ownerType="CUSTOMER"
            ownerId={id}
            categories={categories}
          />
        </CardContent>
      </Card>
    </div>
  );
}
