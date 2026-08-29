import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { SupplierForm } from "@/components/organisms/supplier-form";
import { SupplierVehicleLinks } from "@/components/organisms/supplier-vehicle-links";
import { DocumentUploadDialog } from "@/components/organisms/document-upload-dialog";
import { DocumentsList } from "@/components/organisms/documents-list";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { container } from "@/infra/container";
import { NotFoundError } from "@/core/shared/errors";
import { FILE_ACCEPT } from "@/core/documents/document.entity";
import type { Supplier } from "@/core/suppliers/supplier.entity";
import {
  updateSupplierAction,
  deleteSupplierAction,
} from "@/app/gestao/fornecedores/actions";

export default async function SupplierDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let supplier: Supplier;
  try {
    supplier = await container.suppliers.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const isVehicle = supplier.scope === "VEHICLE";
  const [links, vehicles] = isVehicle
    ? await Promise.all([
        container.suppliers.linksBySupplier(id),
        container.vehicles.listAll(),
      ])
    : [[], []];
  const linkedIds = new Set(links.map((l) => l.vehicleId));
  const unlinked = vehicles
    .filter((v) => !linkedIds.has(v.id))
    .map((v) => ({
      id: v.id,
      label: `${v.brand.name} ${v.model.name}`,
      plate: v.plate,
    }));

  const [docs, docCategories] = await Promise.all([
    container.documents.listByOwner("SUPPLIER", id),
    container.documentCategories.listForOwner("SUPPLIER"),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="link" className="px-0 text-muted-foreground">
            <Link href="/gestao/fornecedores">← Fornecedores</Link>
          </Button>
          <h1 className="text-2xl font-bold">{supplier.name}</h1>
        </div>
        <ConfirmActionButton
          action={deleteSupplierAction}
          hidden={{ supplierId: id }}
          title="Excluir fornecedor?"
          description="Remove o fornecedor e seus vínculos. Não pode ser desfeito."
          triggerLabel="Excluir"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Dados</CardTitle>
        </CardHeader>
        <CardContent>
          <SupplierForm action={updateSupplierAction} supplier={supplier} />
        </CardContent>
      </Card>

      {isVehicle ? (
        <Card>
          <CardHeader>
            <CardTitle>Veículos vinculados</CardTitle>
            <p className="text-xs text-muted-foreground">
              O valor por veículo é o que conta na projeção.
            </p>
          </CardHeader>
          <CardContent>
            <SupplierVehicleLinks
              supplierId={id}
              baseAmount={supplier.monthlyAmount}
              links={links}
              unlinked={unlinked}
            />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Documentos (contrato, NF…)</CardTitle>
          <DocumentUploadDialog
            ownerType="SUPPLIER"
            ownerId={id}
            categories={docCategories}
            accept={FILE_ACCEPT}
            buttonLabel="Anexar documentos"
          />
        </CardHeader>
        <CardContent>
          <DocumentsList
            documents={docs}
            ownerType="SUPPLIER"
            ownerId={id}
            categories={docCategories}
          />
        </CardContent>
      </Card>
    </div>
  );
}
