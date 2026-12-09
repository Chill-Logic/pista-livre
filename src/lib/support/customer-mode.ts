import { CUSTOMER_MODE_MS, customerModeCommand } from "@/core/support/support-ticket";
import { prisma } from "@/infra/db/prisma";
import { customerByPhone } from "./support-chat";

/**
 * "Modo cliente": someone of the team whose number is ALSO a customer's (their
 * own record, or a test customer) asks the bot's private chat to be served by
 * the Estagiário for a while, to see what a customer sees. Only that customer's
 * data: the match is by the phone itself, never by a name the person types.
 *
 * Returns the reply to a command, "customer" when the message goes to the
 * Estagiário, or null when it stays with the Livrinho as always.
 */
export async function customerModeFor(
  user: { id: string },
  phone: string,
  text: string,
  now = new Date(),
): Promise<{ reply: string } | "customer" | null> {
  const command = customerModeCommand(text);
  if (command === "on") {
    const who = await customerByPhone(phone);
    if (who === "none") {
      return {
        reply:
          "Seu número não está no cadastro de nenhum cliente, então não tenho como te atender como cliente. Cadastre um cliente (pode ser de teste) com este telefone e mande \"modo cliente\" de novo.",
      };
    }
    if (who === "many") {
      return { reply: "Achei mais de um cliente com este número. Deixe o telefone em um cadastro só e tente de novo." };
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { whatsappCustomerModeUntil: new Date(now.getTime() + CUSTOMER_MODE_MS) },
    });
    return {
      reply: `Modo cliente ligado por 2 horas. A partir da próxima mensagem quem responde é o Estagiário, do jeito que ele atende o cliente ${who.name} (só os dados desse cadastro). Para voltar, mande "modo equipe".`,
    };
  }
  const current = await prisma.user.findUnique({ where: { id: user.id }, select: { whatsappCustomerModeUntil: true } });
  const active = !!current?.whatsappCustomerModeUntil && current.whatsappCustomerModeUntil > now;
  if (command === "off") {
    if (current?.whatsappCustomerModeUntil) {
      await prisma.user.update({ where: { id: user.id }, data: { whatsappCustomerModeUntil: null } });
    }
    return { reply: active ? "Modo equipe de volta: sou o Livrinho de novo." : "Você já está no modo equipe." };
  }
  return active ? "customer" : null;
}
