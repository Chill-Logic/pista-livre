import { readFileSync } from "node:fs";
import { join } from "node:path";
import puppeteer from "puppeteer";
import type {
  HtmlPdfOptions,
  HtmlPdfRenderer,
} from "@/core/ports/html-pdf.port";

// Logo (data URI, memoizado) — embutido no topo de todo PDF. Se o arquivo não
// existir, segue sem logo (fail-soft).
let logoDataUri: string | null = null;
function getLogo(): string {
  if (logoDataUri !== null) return logoDataUri;
  try {
    const buf = readFileSync(join(process.cwd(), "public", "logo-pdf.png"));
    logoDataUri = `data:image/png;base64,${buf.toString("base64")}`;
  } catch {
    logoDataUri = "";
  }
  return logoDataUri;
}

// Print stylesheet for contracts. Kept neutral and legible; A4 margins come
// from page.pdf() below.
const PAGE_CSS = `
  * { box-sizing: border-box; }
  body {
    font-family: Arial, "Liberation Sans", "Helvetica Neue", sans-serif;
    font-size: 11pt;
    line-height: 1.5;
    color: #1a1a1a;
  }
  h1 { font-size: 15pt; text-align: center; margin: 0 0 18pt; }
  h2 { font-size: 12pt; margin: 16pt 0 6pt; }
  p { margin: 0 0 8pt; text-align: justify; }
  ul { margin: 0 0 8pt 18pt; padding: 0; }
  li { margin: 0 0 2pt; }
  .signatures { margin-top: 72pt; display: flex; gap: 24pt; flex-wrap: wrap; }
  .signatures p { flex: 1; min-width: 200px; }
  .place-date { margin-top: 24pt; }
  .pl-logo { text-align: center; margin: 0 0 14pt; }
  .pl-logo img { height: 46px; }
  /* Defensive: never let stray markup produce underlines or heavy rules. */
  a { color: inherit; text-decoration: none; }
  u { text-decoration: none; }
  hr { display: none; }
`;

function wrap(html: string, title: string, extraCss?: string): string {
  const logo = getLogo();
  const header = logo
    ? `<div class="pl-logo"><img src="${logo}" alt="Pista Livre"></div>`
    : "";
  // O CSS do chamador vem DEPOIS do base: mesma especificidade, última regra
  // ganha — um relatório reveste o estilo de contrato sem fork do adapter.
  const css = extraCss ? `${PAGE_CSS}\n${extraCss}` : PAGE_CSS;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${title}</title><style>${css}</style></head><body>${header}${html}</body></html>`;
}

/** Rodapé com "página X de Y" (Chromium exige estilo inline aqui). */
const FOOTER = `<div style="width:100%;font-family:Arial,sans-serif;font-size:8pt;color:#71717a;padding:0 18mm;text-align:right;">
  <span class="pageNumber"></span> de <span class="totalPages"></span>
</div>`;

/** HTML → PDF via headless Chromium. Launches per call (low volume admin use). */
export class PuppeteerHtmlPdf implements HtmlPdfRenderer {
  async fromHtml(html: string, meta?: HtmlPdfOptions): Promise<Buffer> {
    const browser = await puppeteer.launch({
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
      ],
      ...(process.env.PUPPETEER_EXECUTABLE_PATH
        ? { executablePath: process.env.PUPPETEER_EXECUTABLE_PATH }
        : {}),
    });
    try {
      const page = await browser.newPage();
      await page.setContent(wrap(html, meta?.title ?? "Contrato", meta?.css), {
        waitUntil: "load",
      });
      const pdf = await page.pdf({
        format: "A4",
        printBackground: true,
        margin: { top: "20mm", bottom: "20mm", left: "18mm", right: "18mm" },
        ...(meta?.pageNumbers
          ? {
              displayHeaderFooter: true,
              headerTemplate: "<span></span>",
              footerTemplate: FOOTER,
            }
          : {}),
      });
      return Buffer.from(pdf);
    } finally {
      await browser.close();
    }
  }
}
