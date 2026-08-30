/** Result of a "verificar chave" preview (DICT lookup, before saving). */
export interface PixKeyPreview {
  ok: boolean;
  ownerName?: string;
  bank?: string;
  ownerDocument?: string;
  error?: string;
}
