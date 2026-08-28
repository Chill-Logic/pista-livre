import { FileText } from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/atoms/table";
import { DocumentUploadForm } from "@/components/molecules/document-upload-form";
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
        <DocumentUploadForm
          ownerType="VEHICLE"
          ownerId={vehicleId}
          categories={categories}
          accept={DOCUMENT_ACCEPT}
          buttonLabel="Anexar documento"
        />
      </CardHeader>
      <CardContent className="p-0">
        {documents.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">
            Nenhum documento anexado ainda.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tipo</TableHead>
                <TableHead>Arquivo</TableHead>
                <TableHead>Enviado em</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {documents.map((doc) => (
                <TableRow key={doc.id}>
                  <TableCell className="font-medium">
                    {doc.category?.name ?? "Documento"}
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1.5">
                      <FileText className="h-4 w-4 text-muted-foreground" />
                      {doc.filename}
                    </span>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {doc.createdAt.toLocaleDateString("pt-BR")}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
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
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
