import { FileText } from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { DocumentUploadDialog } from "@/components/organisms/document-upload-dialog";
import { DeleteDocumentButton } from "@/components/molecules/delete-document-button";
import { FileViewDownload } from "@/components/molecules/file-view-download";
import { EditDocumentDialog } from "@/components/organisms/edit-document-dialog";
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
        {documents.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhum documento anexado ainda.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border">
            {documents.map((doc) => (
              <li
                key={doc.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3"
              >
                <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{doc.filename}</p>
                  <p className="text-xs text-muted-foreground">
                    {doc.category?.name ?? "Documento"} ·{" "}
                    {doc.createdAt.toLocaleDateString("pt-BR")}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <FileViewDownload url={doc.url} filename={doc.filename} />
                  <EditDocumentDialog
                    documentId={doc.id}
                    ownerType="VEHICLE"
                    ownerId={vehicleId}
                    currentCategoryId={doc.category?.id}
                    categories={categories}
                  />
                  <DeleteDocumentButton
                    documentId={doc.id}
                    ownerType="VEHICLE"
                    ownerId={vehicleId}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
