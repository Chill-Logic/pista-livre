import { extname } from "node:path";
import { auth } from "@/lib/auth";
import { container } from "@/infra/container";
import { toErrorResponse } from "@/lib/http";
import { UnauthorizedError } from "@/core/shared/errors";

const CONTENT_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

// Streams stored files behind auth (never served as public static assets).
export async function GET(
  req: Request,
  { params }: { params: Promise<{ key: string[] }> },
) {
  try {
    const session = await auth();
    if (!session?.user) throw new UnauthorizedError("Authentication required");

    const { key } = await params;
    const storageKey = key.join("/");
    const bytes = await container.documents.readFile(storageKey);
    if (!bytes) {
      return new Response("Not found", { status: 404 });
    }

    const contentType =
      CONTENT_TYPES[extname(storageKey).toLowerCase()] ??
      "application/octet-stream";

    // ?dl=1 forces a download; ?name= sets the filename shown to the user.
    const url = new URL(req.url);
    const download = url.searchParams.get("dl") === "1";
    const rawName = url.searchParams.get("name");
    const disposition = download
      ? `attachment${rawName ? `; filename="${sanitizeFilename(rawName)}"` : ""}`
      : "inline";

    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": disposition,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

function sanitizeFilename(name: string): string {
  return name.replace(/["\r\n\\]/g, "").slice(0, 200);
}
