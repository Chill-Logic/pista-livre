import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findGuideSections, renderGuide, SYSTEM_GUIDE } from "./system-guide";

const first = (q: string) => findGuideSections(q)[0]?.id;

describe("manual do sistema", () => {
  it("acha a seção pelo jeito que a equipe pergunta", () => {
    assert.equal(first("link que o cliente preenche"), "questionario");
    assert.equal(first("quero alugar"), "questionario");
    assert.equal(first("lead duplicado"), "questionario");
    assert.equal(first("lead suspeito"), "qualidade-do-lead");
    assert.equal(first("descartar como inválido"), "qualidade-do-lead");
    assert.equal(first("ficha técnica do lead"), "qualidade-do-lead");
    assert.equal(first("bloquear ip"), "bloquear-robo");
    assert.equal(first("ataque no formulário"), "bloquear-robo");
    assert.equal(first("captcha"), "bloquear-robo");
    assert.equal(first("cliente suspeito"), "bloquear-robo");
    assert.equal(first("arquivo em quarentena"), "bloquear-robo");
    assert.equal(first("gerar contrato"), "gerar-contrato");
    assert.equal(first("dar baixa"), "recebimento");
    assert.equal(first("cobrança automática"), "cobranca-automatica");
    assert.equal(first("emitir perto do vencimento"), "cobranca-automatica");
    assert.equal(first("não gerar cobrança agora"), "cobranca-automatica");
    assert.equal(first("enviar para assinatura"), "assinatura");
    assert.equal(first("enviando para assinatura"), "assinatura");
    assert.equal(first("permissões da ia"), "usuarios-ia");
    assert.equal(first("outros telefones"), "usuarios-ia");
    assert.equal(first("celular da empresa"), "usuarios-ia");
  });
  it("assunto sem relação não acha nada (vai o índice)", () => {
    assert.deepEqual(findGuideSections("quicksort em python"), []);
  });
  it("preenche os endereços e os ids são únicos", () => {
    const q = SYSTEM_GUIDE.find((s) => s.id === "questionario")!;
    assert.match(renderGuide(q, { gestao: "https://g", cliente: "https://c" }), /https:\/\/c\/quero-alugar/);
    assert.equal(new Set(SYSTEM_GUIDE.map((s) => s.id)).size, SYSTEM_GUIDE.length);
  });
});

describe("manual: novas seções", () => {
  it("acha o contrato de parceiro e o próprio manual", () => {
    assert.equal(first("montar contrato do parceiro"), "contrato-de-parceiro");
    assert.equal(first("rascunho vivo"), "contrato-de-parceiro");
    assert.equal(first("enviar para revisão do parceiro"), "contrato-de-parceiro");
    assert.equal(first("onde fica o manual"), "manual");
  });
  it("acha onde diz que o Livrinho lê Word", () => {
    assert.equal(first("mandar word para o livrinho"), "documentos");
    assert.equal(first("arquivo docx"), "documentos");
    assert.equal(first("colar contrato no livrinho"), "documentos");
  });
  it("acha a troca de vencimento de mensal para semanal", () => {
    assert.equal(first("trocar vencimento de mensal para semanal"), "regras-do-aluguel");
    const section = SYSTEM_GUIDE.find((s) => s.id === "regras-do-aluguel");
    assert.match(section?.text ?? "", /ainda não teve nenhuma cobrança/);
  });
  it("acha o aviso de pagamento no WhatsApp", () => {
    assert.match(SYSTEM_GUIDE.map((s) => s.text).join("\n"), /Avisar o cliente no WhatsApp/);
    assert.match(SYSTEM_GUIDE.map((s) => s.text).join("\n"), /Avisar o parceiro no WhatsApp/);
  });
  it("acha que o Livrinho vê o contrato e os termos juntos", () => {
    assert.equal(first("livrinho vê os termos"), "contrato-de-parceiro");
  });
  it("acha o cálculo do repasse do parceiro", () => {
    assert.equal(first("calcular repasse"), "repasse-do-parceiro");
    assert.equal(first("extrato do mês do contrato"), "repasse-do-parceiro");
  });

  it("acha o extrato e o repasse pago do parceiro", () => {
    assert.equal(first("extrato do parceiro"), "conta-do-parceiro");
    assert.equal(first("registrar repasse pago"), "conta-do-parceiro");
    assert.equal(first("ver como o parceiro"), "conta-do-parceiro");
  });
  it("acha as despesas do parceiro", () => {
    assert.equal(first("ipva atrasado do parceiro"), "despesas-do-parceiro");
    assert.equal(first("lançar despesa no contrato"), "despesas-do-parceiro");
  });
  it("acha as notificações", () => {
    assert.equal(first("ativar notificações"), "notificacoes");
    assert.equal(first("sininho"), "notificacoes");
    assert.equal(first("receber no celular"), "notificacoes");
  });
  it("acha o Painel › Hoje e a situação da locação", () => {
    assert.equal(first("o que fazer hoje"), "painel-hoje");
    assert.equal(first("quem cobrar hoje"), "painel-hoje");
    assert.equal(first("motos paradas"), "painel-hoje");
    assert.equal(first("quanto falta pagar"), "situacao-da-locacao");
    assert.equal(first("próximo vencimento"), "situacao-da-locacao");
  });
  it("acha o saldo de locação encerrada e a transferência para débito", () => {
    assert.equal(first("transferir saldo para débito"), "saldo-de-locacao-encerrada");
    assert.equal(first("locação encerrada com saldo"), "saldo-de-locacao-encerrada");
    assert.equal(first("locação cancelada"), "situacao-da-locacao");
  });
  it("acha o reembolso: aprovar, vincular a manutenção e marcar como pago", () => {
    assert.equal(first("aprovar reembolso"), "reembolso");
    assert.equal(first("vincular manutenção ao reembolso"), "reembolso");
    assert.equal(first("marcar reembolso como pago"), "reembolso");
    assert.equal(first("anexar ao reembolso"), "reembolso");
    assert.equal(first("anexar recibo no pedido de reembolso"), "reembolso");
  });
  it("acha o extrato bancário e a transferência interna", () => {
    assert.equal(first("transferência interna"), "extrato-bancario");
    assert.equal(first("extrato do inter"), "extrato-bancario");
    assert.equal(first("transferência entre contas"), "extrato-bancario");
  });
  it("acha o extrato pelo Livrinho", () => {
    assert.equal(first("me manda o extrato de outubro"), "extrato-pelo-livrinho");
    assert.equal(first("descrever lançamentos"), "extrato-pelo-livrinho");
  });
  it("caução no feriado cai na seção da locação", () => {
    assert.equal(first("parcela da caução no feriado"), "nova-locacao");
  });
  it("acha os contatos de emergência", () => {
    assert.equal(first("contato de emergência"), "contatos-de-emergencia");
    assert.equal(first("mais de um contato de emergência"), "contatos-de-emergencia");
  });
  it("acha a cobrança do saldo devedor", () => {
    assert.equal(first("cobrar o saldo devedor"), "cobrar-saldo-devedor");
    assert.equal(first("link de pagamento"), "cobrar-saldo-devedor");
  });
  it("acha a taxa de manutenção", () => {
    assert.equal(first("qual a nossa taxa de manutenção"), "analise-de-manutencao");
    assert.equal(first("qual moto gasta mais de manutenção"), "analise-de-manutencao");
    assert.equal(first("custo por km"), "analise-de-manutencao");
  });
  it("acha as notas", () => {
    assert.equal(first("anotar na locação"), "notas");
    assert.equal(first("nota com arquivo"), "notas");
  });
  it("acha o Livrinho no WhatsApp", () => {
    assert.equal(first("bot do whatsapp"), "livrinho-no-whatsapp");
    assert.equal(first("token do bot"), "livrinho-no-whatsapp");
    assert.equal(first("trocar número do bot"), "livrinho-no-whatsapp");
    assert.equal(first("aprovar ação no whatsapp"), "livrinho-no-whatsapp");
    assert.equal(first("código de confirmação"), "livrinho-no-whatsapp");
    assert.equal(first("continuar a conversa"), "livrinho-no-whatsapp");
    assert.equal(first("não ouvi o áudio"), "livrinho-no-whatsapp");
    assert.equal(first("multa por atraso"), "regras-de-cobranca");
    assert.equal(first("registra essa manutenção"), "livrinho-no-whatsapp");
    assert.equal(first("lembrete de vencimento"), "notificacoes");
  });
  it("acha o atendimento do cliente no WhatsApp", () => {
    assert.equal(first("assumir atendimento"), "atendimento");
    assert.equal(first("protocolo"), "atendimento");
    assert.equal(first("estagiário"), "atendimento");
    assert.equal(first("cliente pediu atendimento"), "atendimento");
  });
  it("toda seção tem capítulo", () => {
    for (const s of SYSTEM_GUIDE) assert.ok(s.area, s.id);
  });
});

describe("manual: pedidos de manutenção", () => {
  it("acha pelo jeito que a equipe pergunta", () => {
    assert.equal(first("tem como subir pedidos de manutenção"), "pedido-de-manutencao");
    assert.equal(first("cliente viu que precisa trocar relação"), "pedido-de-manutencao");
    assert.equal(first("dispensar pedido"), "pedido-de-manutencao");
    assert.equal(first("cliente arcou com a manutenção do pedido"), "pedido-de-manutencao");
  });
});

describe("manual: regra de manutenção", () => {
  it("acha pelo jeito que a equipe pergunta", () => {
    assert.equal(first("cliente cuida do óleo"), "regra-de-manutencao");
    assert.equal(first("registrar troca de óleo"), "regra-de-manutencao");
    assert.equal(first("histórico de cuidados"), "regra-de-manutencao");
    assert.equal(first("esconder reembolso do cliente"), "regra-de-manutencao");
    assert.equal(first("pode pedir reembolso"), "regra-de-manutencao");
    assert.equal(first("onde o cliente registra a troca de óleo"), "regra-de-manutencao");
    assert.equal(first("pedido corretivo"), "pedido-de-manutencao");
  });
});

describe("manual: condutor adicional", () => {
  it("acha pelo jeito que a equipe pergunta", () => {
    assert.equal(first("condutor adicional"), "condutor-adicional");
    assert.equal(first("como coloco o pai como condutor"), "condutor-adicional");
    assert.equal(first("devedor solidário"), "condutor-adicional");
    assert.equal(first("dispensar taxa do condutor"), "condutor-adicional");
  });
});

describe("manual: contrato bloqueado pela revisão", () => {
  it("acha pelo jeito que a equipe pergunta", () => {
    assert.equal(first("não deixa gerar o contrato"), "gerar-contrato");
    assert.equal(first("contrato bloqueado"), "gerar-contrato");
    assert.equal(first("assinatura repetida"), "gerar-contrato");
    assert.equal(first("campo em branco no contrato"), "gerar-contrato");
  });
});

describe("manual: revisão do contrato por IA", () => {
  it("acha pelo jeito que a equipe pergunta", () => {
    assert.equal(first("revisão por ia do contrato"), "gerar-contrato");
    assert.equal(first("apontamento da ia"), "gerar-contrato");
  });
});

describe("manual: link de pagamento e emissão sem resposta do Asaas", () => {
  it("explica a baixa no cartão, a agrupada que não sai e a reserva da emissão", () => {
    const link = SYSTEM_GUIDE.find((s) => s.id === "cobrar-saldo-devedor")!.text;
    assert.match(link, /recebida/);
    assert.match(link, /o link sai SEM o valor dela/);
    const emit = SYSTEM_GUIDE.find((s) => s.id === "nova-cobranca")!.text;
    assert.match(emit, /fica reservada aqui/);
    assert.match(emit, /Emitir mesmo assim/);
  });
});

describe("manual: caixinha do parceiro", () => {
  it("acha pelo jeito que a equipe pergunta", () => {
    assert.equal(first("separar o dinheiro do parceiro"), "caixinha-do-parceiro");
    assert.equal(first("caixinha"), "caixinha-do-parceiro");
    assert.equal(first("quanto falta separar"), "caixinha-do-parceiro");
  });
});

describe("manual: fim do contrato", () => {
  it("acha pelo jeito que a equipe pergunta", () => {
    assert.equal(first("contrato acabou"), "fim-do-contrato");
    assert.equal(first("prazo vencido"), "fim-do-contrato");
    assert.equal(first("renovar contrato"), "fim-do-contrato");
    assert.equal(first("cobrança parou"), "fim-do-contrato");
  });
});
