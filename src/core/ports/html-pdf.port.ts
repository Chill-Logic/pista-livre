/**
 * Outbound port for rendering an HTML document to PDF bytes. Kept separate from
 * PdfGenerator (which draws fixed layouts) so the heavy HTML engine (Chromium)
 * is only wired where contracts need it.
 */
export interface HtmlPdfRenderer {
  fromHtml(html: string, meta?: { title?: string }): Promise<Buffer>;
}
