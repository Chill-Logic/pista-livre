import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/contracts/options → {aiEnabled}. Whether the AI assistant is
 * configured — hide "Personalizar com IA" (contracts AND proposals) when false.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  return NextResponse.json({ aiEnabled: await container.contractAssistant.isEnabled() });
});
