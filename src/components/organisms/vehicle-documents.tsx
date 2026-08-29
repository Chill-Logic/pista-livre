import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { DocumentUploadDialog } from "@/components/organisms/document-upload-dialog";
import { DocumentsList } from "@/components/organisms/documents-list";
import {
  ALLOWED_DOCUMENT_TYPES,
  type Document,
} from "@/core/documents/document.entity";

const DOCUMENT_ACCEPT = ALLOWED_DOCUMENT_TYPES.join(",");

export function VehicleDocuments({
  vehicleId,
  documents,
  categories,
}: {
  vehicleId: string;
  documents: Document[];
  categories: { id: string; name: string }[];
}) {
  return (
    <Card>
      <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle>Documentos</CardTitle>
        <DocumentUploadDialog
          ownerType="VEHICLE"
          ownerId={vehicleId}
          categories={categories}
          accept={DOCUMENT_ACCEPT}
          buttonLabel="Anexar documentos"
        />
      </CardHeader>
      <CardContent>
        <DocumentsList
          documents={documents}
          ownerType="VEHICLE"
          ownerId={vehicleId}
          categories={categories}
        />
      </CardContent>
    </Card>
  );
}
