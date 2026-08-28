import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import type {
  FileStorage,
  PutObjectInput,
  StoredFile,
} from "@/core/ports/storage.port";

/**
 * Stores files on local disk. Files are NOT served as static assets — they are
 * streamed back through an authenticated route (see publicBaseUrl, which points
 * at that route). An S3 adapter can replace this with zero domain changes.
 */
export class LocalFileStorage implements FileStorage {
  private readonly root: string;

  constructor(
    rootDir: string,
    private readonly publicBaseUrl: string,
  ) {
    this.root = resolve(rootDir);
  }

  async put(input: PutObjectInput): Promise<StoredFile> {
    const ext = extname(input.filename).toLowerCase();
    const key = `${input.namespace}/${randomUUID()}${ext}`;
    const absolutePath = this.resolveKey(key);

    await mkdir(join(this.root, input.namespace), { recursive: true });
    await writeFile(absolutePath, input.body);

    return {
      key,
      url: `${this.publicBaseUrl}/${key}`,
      size: input.body.byteLength,
      contentType: input.contentType,
    };
  }

  async read(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.resolveKey(key));
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    await unlink(this.resolveKey(key)).catch(() => {
      // Already gone — deleting a non-existent object is not an error.
    });
  }

  // Resolve a key to an absolute path, guarding against path traversal.
  private resolveKey(key: string): string {
    const abs = resolve(this.root, key);
    if (abs !== this.root && !abs.startsWith(this.root + sep)) {
      throw new Error("Invalid storage key");
    }
    return abs;
  }
}
