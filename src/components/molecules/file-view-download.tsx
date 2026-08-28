import { Download, Eye } from "lucide-react";
import { Button } from "@/components/atoms/button";

/** View (open in a new tab) and download buttons for a stored file. */
export function FileViewDownload({
  url,
  filename,
}: {
  url: string;
  filename: string;
}) {
  const downloadUrl = `${url}?dl=1&name=${encodeURIComponent(filename)}`;
  return (
    <>
      <Button asChild variant="ghost" size="icon" title="Visualizar">
        <a href={url} target="_blank" rel="noopener noreferrer">
          <Eye className="h-4 w-4" />
        </a>
      </Button>
      <Button asChild variant="ghost" size="icon" title="Baixar">
        <a href={downloadUrl}>
          <Download className="h-4 w-4" />
        </a>
      </Button>
    </>
  );
}
