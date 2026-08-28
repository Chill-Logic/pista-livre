export interface StoredFile {
  key: string;
  url: string;
  size: number;
  contentType: string;
}

export interface PutObjectInput {
  /** Logical folder, e.g. "vehicles/<id>". */
  namespace: string;
  filename: string;
  contentType: string;
  body: Buffer;
}

/**
 * Outbound port for binary storage. The local-disk adapter satisfies it today;
 * an S3 adapter can drop in with zero domain changes.
 */
export interface FileStorage {
  put(input: PutObjectInput): Promise<StoredFile>;
  /** Read an object's bytes, or null if it does not exist. */
  read(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}
