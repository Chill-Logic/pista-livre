import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import { env } from "@/infra/config/env";

/**
 * Application-level field encryption for sensitive PII at rest (CPF, RG, CNH,
 * pix keys). This is NOT end-to-end encryption — the server holds the key and
 * decrypts on read (it must, to bill/render/contract). It shrinks the blast
 * radius of a DB/backup leak: the columns are AES-256-GCM ciphertext instead of
 * plaintext.
 *
 * Format: `enc:v1:<iv>:<tag>:<ciphertext>` (all base64). The version tag lets us
 * rotate the algorithm/key later. Values without the prefix are treated as
 * legacy PLAINTEXT and passed through on read — so turning encryption on is
 * zero-downtime and a backfill can migrate old rows lazily.
 *
 * When `FIELD_ENCRYPTION_KEY` is unset the cipher runs in PASSTHROUGH mode
 * (identity) — dev works without a key; nothing is silently half-encrypted.
 */
const PREFIX = "enc:v1:";
const ALGO = "aes-256-gcm";
const IV_BYTES = 12;
// Header marking our encrypted file-byte format (see encryptBytes/decryptBytes).
const FILE_MAGIC = Buffer.from("PLENC1\0", "utf8");

export class FieldCipher {
  private readonly key: Buffer | null;
  private readonly indexKey: Buffer;

  /**
   * @param keyBase64  encryption key (32 bytes base64); empty = passthrough.
   * @param indexSecret STABLE secret for blind indexes (we pass AUTH_SECRET) —
   *   deliberately INDEPENDENT of the encryption key, so a blind index computes
   *   the same value whether or not field encryption is turned on. That keeps
   *   CPF lookups/uniqueness working across the on/off transition.
   */
  constructor(keyBase64: string, indexSecret: string) {
    if (keyBase64) {
      const raw = Buffer.from(keyBase64, "base64");
      if (raw.length !== 32) {
        throw new Error(
          "FIELD_ENCRYPTION_KEY must be 32 bytes, base64-encoded (e.g. `openssl rand -base64 32`)",
        );
      }
      this.key = raw;
    } else {
      this.key = null;
    }
    // Blind-index key derived from a stable secret (not the encryption key).
    this.indexKey = createHmac("sha256", indexSecret || "pista-livre-index")
      .update("blind-index-v1")
      .digest();
  }

  /** Whether encryption is actually configured (key present). */
  get enabled(): boolean {
    return this.key !== null;
  }

  encrypt(value: string): string;
  encrypt(value: null): null;
  encrypt(value: undefined): undefined;
  encrypt(value: string | null): string | null;
  encrypt(value: string | null | undefined): string | null | undefined;
  encrypt(value: string | null | undefined): string | null | undefined {
    if (value === null || value === undefined) return value;
    if (!this.key) return value; // passthrough (no key configured)
    if (value.startsWith(PREFIX)) return value; // already encrypted (idempotent)

    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGO, this.key, iv);
    const ct = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return (
      PREFIX +
      [iv, tag, ct].map((b) => b.toString("base64")).join(":")
    );
  }

  decrypt(value: string): string;
  decrypt(value: null): null;
  decrypt(value: undefined): undefined;
  decrypt(value: string | null): string | null;
  decrypt(value: string | null | undefined): string | null | undefined;
  decrypt(value: string | null | undefined): string | null | undefined {
    if (value === null || value === undefined) return value;
    if (!value.startsWith(PREFIX)) return value; // legacy plaintext — passthrough
    if (!this.key) {
      throw new Error(
        "Found encrypted value but FIELD_ENCRYPTION_KEY is not set",
      );
    }
    const [ivB64, tagB64, ctB64] = value.slice(PREFIX.length).split(":");
    const iv = Buffer.from(ivB64, "base64");
    const tag = Buffer.from(tagB64, "base64");
    const ct = Buffer.from(ctB64, "base64");
    const decipher = createDecipheriv(ALGO, this.key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString(
      "utf8",
    );
  }

  /**
   * Deterministic keyed hash for equality lookups / uniqueness on an encrypted
   * column (a "blind index"). Same input → same output, so it can be indexed and
   * matched without revealing the plaintext. Always available (keyed by the
   * stable index secret), so it works regardless of encryption being on/off.
   */
  blindIndex(value: string): string {
    return createHmac("sha256", this.indexKey).update(value).digest("hex");
  }

  /**
   * Encrypt raw file bytes at rest. Output = MAGIC | iv(12) | tag(16) |
   * ciphertext. Passthrough when no key (dev) — stores plaintext, still readable.
   */
  encryptBytes(buf: Buffer): Buffer {
    if (!this.key) return buf;
    if (buf.length >= FILE_MAGIC.length && buf.subarray(0, FILE_MAGIC.length).equals(FILE_MAGIC)) {
      return buf; // already encrypted (idempotent)
    }
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGO, this.key, iv);
    const ct = Buffer.concat([cipher.update(buf), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([FILE_MAGIC, iv, tag, ct]);
  }

  /** Decrypt file bytes; passthrough for legacy/plaintext (no MAGIC header). */
  decryptBytes(buf: Buffer): Buffer {
    if (
      buf.length < FILE_MAGIC.length ||
      !buf.subarray(0, FILE_MAGIC.length).equals(FILE_MAGIC)
    ) {
      return buf; // not our format → plaintext, passthrough
    }
    if (!this.key) {
      throw new Error("Found encrypted file but FIELD_ENCRYPTION_KEY is not set");
    }
    const start = FILE_MAGIC.length;
    const iv = buf.subarray(start, start + IV_BYTES);
    const tag = buf.subarray(start + IV_BYTES, start + IV_BYTES + 16);
    const ct = buf.subarray(start + IV_BYTES + 16);
    const decipher = createDecipheriv(ALGO, this.key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]);
  }
}

/**
 * Process-wide cipher, reading the key from the validated env. Lives on
 * globalThis so it survives Next's multiple module graphs (like the container).
 */
const globalForCipher = globalThis as unknown as {
  __pistaLivreFieldCipher?: FieldCipher;
};

export const fieldCipher: FieldCipher =
  globalForCipher.__pistaLivreFieldCipher ??
  (globalForCipher.__pistaLivreFieldCipher = new FieldCipher(
    env.FIELD_ENCRYPTION_KEY,
    env.AUTH_SECRET,
  ));
