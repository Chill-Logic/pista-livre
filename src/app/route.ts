import { container } from "@/infra/container";
import { env } from "@/infra/config/env";

const DEFAULT_TITLE = "Pista Livre";
const DEFAULT_DESCRIPTION = "Aluguel de motos e veículos para quem trabalha com aplicativo.";

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The SPA's index.html with the published page's title and description in <head>. */
function withMeta(html: string, title: string, description: string, url: string): string {
  const head = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:url" content="${escapeHtml(url)}" />`,
  ].join("\n    ");
  return html
    .replace(/<title>[\s\S]*?<\/title>\s*/i, "")
    .replace(/<meta\s+name="description"[^>]*>\s*/i, "")
    .replace(/<\/head>/i, `    ${head}\n  </head>`);
}

/**
 * GET / → the public landing. The page itself is the SPA (built on Vercel);
 * here it gets the published page's title and description, so links shared
 * and search engines read them without running the app. If the SPA cannot be
 * fetched, the visitor goes to the lead form instead of a blank page.
 */
export async function GET() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    const [res, published] = await Promise.all([
      fetch(`${env.SPA_LANDING_URL}/index.html`, { cache: "no-store", signal: controller.signal }),
      container.landing.published().catch(() => null),
    ]);
    clearTimeout(timer);
    if (!res.ok) throw new Error(`SPA respondeu ${res.status}`);
    const props = published?.publishedData?.root?.props ?? {};
    const title = typeof props.title === "string" && props.title.trim() ? props.title.trim() : DEFAULT_TITLE;
    const description =
      typeof props.description === "string" && props.description.trim() ? props.description.trim() : DEFAULT_DESCRIPTION;
    const html = withMeta(await res.text(), title, description, `${env.APP_URL.replace(/\/$/, "")}/`);
    return new Response(html, {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=60" },
    });
  } catch (error) {
    console.warn("[landing] não foi possível servir a landing:", error);
    return Response.redirect(`${env.SPA_CLIENTE_URL}/quero-alugar`, 307);
  }
}
