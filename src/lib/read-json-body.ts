import { BadRequestError } from "@/core/shared/errors";

/**
 * The request's JSON body. An EMPTY body is `{}` (a POST without fields); a
 * body that is not valid JSON is a 400 — it used to become `{}` silently
 * (`req.json().catch(() => ({}))`), so a broken client "saved" nothing and got
 * a 2xx or a misleading field error. Next-free: AI tools and scripts may use it.
 */
export async function readJsonBody<T = Record<string, unknown>>(req: Request): Promise<T> {
  const text = await req.text();
  if (text.trim() === "") return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new BadRequestError("O corpo do pedido não é um JSON válido");
  }
}
