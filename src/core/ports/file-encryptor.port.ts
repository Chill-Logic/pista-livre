/**
 * Optional at-rest encryption for stored file BYTES (distinct from the string
 * field cipher). Used for sensitive attachments (e.g. company certs/keys, a
 * senhas.txt) so the bucket holds ciphertext, not plaintext — while the UI keeps
 * the same upload/download flow. Both ops are pass-throughs when no key is set
 * or the bytes aren't in our format, so it's backward-compatible.
 */
export interface FileEncryptor {
  encryptBytes(buf: Buffer): Buffer;
  decryptBytes(buf: Buffer): Buffer;
}
