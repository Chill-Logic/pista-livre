import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { DocumentUploadDialog } from "@/components/organisms/document-upload-dialog";
import { DeleteDocumentButton } from "@/components/molecules/delete-document-button";
import { ALLOWED_IMAGE_TYPES, type Document } from "@/core/documents/document.entity";

const IMAGE_ACCEPT = ALLOWED_IMAGE_TYPES.join(",");

export function VehiclePhotos({
  vehicleId,
  photos,
  categoryId,
}: {
  vehicleId: string;
  photos: Document[];
  categoryId?: string;
}) {
  return (
    <Card>
      <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle>Fotos</CardTitle>
        <DocumentUploadDialog
          ownerType="VEHICLE"
          ownerId={vehicleId}
          categoryId={categoryId}
          accept={IMAGE_ACCEPT}
          buttonLabel="Enviar fotos"
          title="Enviar fotos"
          description="Solte as imagens ou clique para escolher e salve tudo de uma vez."
        />
      </CardHeader>
      <CardContent>
        {photos.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhuma foto anexada ainda.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {photos.map((photo) => (
              <div key={photo.id} className="group relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photo.url}
                  alt={photo.filename}
                  className="aspect-video w-full rounded-md border object-cover"
                />
                <div className="absolute right-1 top-1 rounded-md bg-card/80 opacity-0 backdrop-blur transition-opacity group-hover:opacity-100">
                  <DeleteDocumentButton
                    documentId={photo.id}
                    ownerType="VEHICLE"
                    ownerId={vehicleId}
                    title="Excluir foto"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
