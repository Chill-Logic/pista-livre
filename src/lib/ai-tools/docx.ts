import mammoth from "mammoth";

/** The MIME of a Word file (.docx). */
export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Room for a long contract (a 20-page one is ~60k characters); past this, the text is cut. */
export const DOCX_MAX_CHARS = 150_000;

/**
 * A .docx by its bytes: a ZIP (PK\x03\x04) that carries `word/document.xml`.
 * The names of a ZIP's entries are plain text inside it, so a search finds them.
 * (The old binary .doc is not a ZIP and is not accepted.)
 */
export function isDocx(body: Buffer): boolean {
  if (body.length < 4 || body.readUInt32BE(0) !== 0x504b0304) return false;
  return body.includes("word/document.xml");
}

/**
 * The text of a Word file as simple HTML (headings, bold, lists, tables), the
 * way the model reads it: images are dropped (they would go as base64 and cost
 * a fortune in tokens), and a very long text is cut with a note.
 * null = the file has no text (or could not be opened).
 */
export async function docxToText(body: Buffer): Promise<string | null> {
  try {
    const { value } = await mammoth.convertToHtml(
      { buffer: body },
      { convertImage: mammoth.images.imgElement(async () => ({ src: "" })) },
    );
    const html = value.replace(/<img[^>]*>/g, "").trim();
    if (!html.replace(/<[^>]+>/g, "").trim()) return null;
    return html.length > DOCX_MAX_CHARS
      ? `${html.slice(0, DOCX_MAX_CHARS)}\n[… texto cortado: o arquivo passa de ${DOCX_MAX_CHARS.toLocaleString("pt-BR")} caracteres]`
      : html;
  } catch {
    return null;
  }
}
