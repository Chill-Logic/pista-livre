import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { toErrorResponse } from "@/lib/http";

/**
 * Banco Inter pix-RECEBIMENTO webhook (Pix API).
 *
 * Rota de CATCH-ALL opcional de propósito: a especificação do Pix manda o PSP
 * chamar a URL cadastrada **acrescida de `/pix`**, e nós cadastramos uma URL que
 * já termina em `/pix` — então a chamada pode chegar aqui ou em `/pix/pix`,
 * dependendo de o Inter seguir a convenção à risca. Aceitar os dois caminhos
 * custa um arquivo e tira a dúvida do caminho crítico; apostar na convenção
 * errada significa registro aceito e notificação nenhuma, que é o pior tipo de
 * falha: silenciosa.
 *
 * A pix landed on our Inter key →
 * the balance changed. We don't mirror incoming pix (balance is read-through); we
 * just emit `bank.updated` so open Financeiro screens refresh live. No shared
 * secret on the callback, but there's nothing to spoof into state — the worst a
 * bogus call does is trigger a balance re-read. Idempotent + audited.
 */
export async function POST(req: Request) {
  const rawBody = await req.text();

  try {
    const { received, endToEndIds } =
      await container.bankProvider.parsePixReceivedWebhook(rawBody);
    console.log("[inter] pix recebido (webhook):", received, "pix");

    const eventId = `inter-pix:${createHash("sha256").update(rawBody).digest("hex")}`;

    const outcome = await container.webhooks.ingest(
      {
        provider: "inter",
        eventId,
        eventType: "PIX_RECEBIDO",
        payload: safeJson(rawBody),
      },
      async () => {
        if (received <= 0) return "ignored";
        container.eventBus.publish({
          type: "bank.updated",
          payload: { account: "INTER" },
        });
        // "Transação recebida" and "Pix para conciliar" in seconds, not 30 min:
        // the statement is read until these pix (by endToEndId) show up there.
        container.notificationRouter.scheduleBankCheck(endToEndIds);
        return "processed";
      },
    );

    const status = outcome === "failed" ? 500 : 200;
    return NextResponse.json({ received: true, outcome }, { status });
  } catch (error) {
    return toErrorResponse(error);
  }
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return { raw };
  }
}
