import puppeteer from "puppeteer";
import type { HtmlPdfRenderer } from "@/core/ports/html-pdf.port";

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
`;

function wrap(html: string, title: string): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${title}</title><style>${PAGE_CSS}</style></head><body>${html}</body></html>`;
}

/** HTML → PDF via headless Chromium. Launches per call (low volume admin use). */
export class PuppeteerHtmlPdf implements HtmlPdfRenderer {
  async fromHtml(html: string, meta?: { title?: string }): Promise<Buffer> {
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
      await page.setContent(wrap(html, meta?.title ?? "Contrato"), {
        waitUntil: "load",
      });
      const pdf = await page.pdf({
        format: "A4",
        printBackground: true,
        margin: { top: "20mm", bottom: "20mm", left: "18mm", right: "18mm" },
      });
      return Buffer.from(pdf);
    } finally {
      await browser.close();
    }
  }
}
