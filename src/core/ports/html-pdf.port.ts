export interface HtmlPdfOptions {
  title?: string;
  /**
   * CSS extra, aplicado DEPOIS do estilo base — é assim que um documento com
   * outra cara (um relatório, não um contrato) se impõe sem que o adapter
   * precise saber quem o chamou.
   */
  css?: string;
  /** Rodapé com numeração de páginas (relatórios; contrato não usa). */
  pageNumbers?: boolean;
}

/**
 * Outbound port for rendering an HTML document to PDF bytes. Kept separate from
 * PdfGenerator (which draws fixed layouts) so the heavy HTML engine (Chromium)
 * is only wired where contracts need it.
 */
export interface HtmlPdfRenderer {
  fromHtml(html: string, meta?: HtmlPdfOptions): Promise<Buffer>;
}
