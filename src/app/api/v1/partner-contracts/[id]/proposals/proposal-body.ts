import { container } from "@/infra/container";

/**
 * The text a proposal (or a straight-to-signature version) freezes: the one
 * sent by the screen, or — when it sends none — the contract's living draft
 * (the text the editor, the chat and MCP have been working on).
 */
export async function contractBodyHtml(contractId: string, body: Record<string, unknown>): Promise<string> {
  const sent = typeof body.html === "string" ? body.html.trim() : "";
  if (sent) return sent;
  const draft = await container.contractDrafts.findForPartnerContract(contractId);
  return draft?.html ?? "";
}
