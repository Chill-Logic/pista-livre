import { similarity, soundOf } from "@/core/shared/fuzzy";

/**
 * The system's own manual, for the assistant ("como faço…?", "onde fica…?",
 * "qual o link…?"). Short, practical, in the words the team uses; paths are
 * the menu as it is on screen. Keep it in step with the webapp when a flow
 * changes — a wrong how-to is worse than none.
 */
/** The manual's chapters, in the order the screen shows them. */
export const GUIDE_AREAS = [
  "Primeiros passos",
  "Comercial",
  "Locação e contrato",
  "Cobrança e financeiro",
  "Parceiros",
  "Configurações",
] as const;
export type GuideArea = (typeof GUIDE_AREAS)[number];

export interface GuideSection {
  id: string;
  /** The chapter on the Manual screen. */
  area: GuideArea;
  title: string;
  /** Words people use for it (search). */
  keywords: string[];
  /** The how-to. `{gestao}` / `{cliente}` = the app addresses. */
  text: string;
}

export const SYSTEM_GUIDE: GuideSection[] = [
  {
    id: "busca-universal",
    area: "Primeiros passos",
    title: "Busca universal (Ctrl+K): achar qualquer coisa no sistema",
    keywords: [
      "busca", "buscar", "procurar", "pesquisar", "achar", "encontrar", "ctrl k", "ctrl+k", "atalho de busca",
      "onde acho", "não acho", "lupa", "busca rápida", "procuro", "buscar placa", "procurar placa", "procurar pelo valor", "procurar pela data",
    ],
    text: [
      "Em qualquer tela da gestão: aperte Ctrl+K (Cmd+K no Mac) ou / (fora de um campo de texto). No computador também há o botão \"Buscar\" no topo; no celular, a lupa na barra de cima abre a busca em tela cheia.",
      "Uma caixa só acha: locações, cobranças, clientes, veículos, manutenções, débitos de clientes, pix recebidos, leads, propostas, documentos (inclusive o texto de recibos e notas em PDF), vistorias, dívidas da empresa, contas do mês, custos fixos e parceiros — além das telas do menu, das ações (\"Nova locação\", \"Novo cliente\", \"Registrar manutenção\"…) e deste manual.",
      "Atalhos que ela reconhece sozinha: placa (TUJ4I72 ou tuj-4i72) → o veículo e a locação dele; código da locação (LOC-…); CPF completo → o cliente; telefone com DDD; e-mail; valor (\"130,16\" ou \"R$ 450\") → cobranças, débitos, manutenções e contas com esse valor; data (\"22/07\" ou \"22/07/2026\") → o que venceu, foi pago ou aconteceu no dia; id do pix (E2E).",
      "Nome com erro de digitação também acha (\"mariana sousa\" acha \"Mariana Souza\"). Os resultados vêm em grupos (Locações, Cobranças, Clientes, Veículos…); setas ↑/↓ escolhem, Enter abre, Esc fecha. No computador, a coluna da direita mostra o resumo do item escolhido. \"Ver todos\" abre mais resultados de um grupo.",
      "A caixa vazia mostra as últimas buscas e atalhos. O que foi cadastrado ou mudou aparece na busca em segundos.",
    ].join("\n"),
  },
  {
    id: "manual",
    area: "Primeiros passos",
    title: "Manual do sistema: onde consultar",
    keywords: ["manual", "ajuda", "documentação", "tutorial", "passo a passo", "onde aprendo", "guia do sistema"],
    text: [
      "Configurações › Manual: todas as seções deste manual, por assunto, com uma busca no topo. Cada seção tem um endereço próprio para mandar a um colega (botão \"Copiar link\").",
      "Também dá para perguntar direto: Ctrl+K e escreva a dúvida (\"como gero o contrato?\") ou pergunte ao Livrinho, que consulta o mesmo manual.",
    ].join("\n"),
  },
  {
    id: "notificacoes",
    area: "Primeiros passos",
    title: "Notificações: o sininho, o push no celular e o que cada um recebe",
    keywords: [
      "notificação", "notificações", "notificacoes", "sininho", "sino", "push", "aviso", "avisos", "alerta",
      "ativar notificações", "receber no celular", "não recebo aviso", "resumo do dia", "bom dia", "desligar aviso", "aviso de pagamento", "avisar quando pagar", "aviso de atraso", "aviso de assinatura", "avisos no whatsapp", "aviso no grupo", "transação recebida", "transação enviada", "pix recebido no grupo", "vence em breve", "lembrete de vencimento",
    ],
    text: [
      "O sininho no topo da tela guarda todos os avisos do que mexe na operação. O número em vermelho são os não lidos; tocar no aviso abre a tela que resolve.",
      "Dinheiro: pagamento recebido (Asaas ou baixa no sistema), cobrança emitida, cobrança com 1, 3, 7 e 15 dias de atraso, pix para conciliar, cobrança automática que falhou e nota fiscal autorizada, cancelada ou com erro.",
      "Operação: locação nova e mudança de situação da locação, veículo que mudou de situação, cliente novo, documento enviado para assinatura, assinado, cancelado ou recusado, reembolso pedido e reembolso respondido.",
      "Comercial: lead novo e cadastro enviado pelo questionário ou pré-cadastro. E o resumo do dia, às 8h, com quem cobrar, veículos parados e leads novos.",
      "Para receber também com o sistema fechado: toque em \"Ativar\" no convite que aparece no topo, ou vá em Configurações › Notificações › \"Ativar push neste aparelho\" (faça em cada celular ou computador). \"Enviar teste\" confere se chegou.",
      "No iPhone o push só funciona com o app instalado na tela inicial (Compartilhar › Adicionar à Tela de Início) e aberto por lá. Quem não ativa o push não perde nada: tudo fica no sininho.",
      "Avisos no grupo do WhatsApp (administrador, em Integrações › WhatsApp › Avisos no grupo): escolha o grupo e liga um a um os avisos que vão para lá. Cada evento vai uma vez só, com o link da tela. Ali também se escolhe o aviso \"Cobrança vence em breve\": para o mensal e para o semanal, começar a avisar X dias antes e repetir de Z em Z dias até vencer (ex.: 10 e 3 avisa com 10, 7, 4 e 1 dia; Z vazio = um aviso só). A diária não tem. \"Enviar teste\" confere. Responder a um aviso no grupo chamando o bot (ex.: \"livrinho, quem é esse cliente?\") funciona. Aviso que não chegou ao grupo fica na lista de falhas da mesma tela, com o motivo, para reenviar; o que ficou no meio do envio porque o servidor reiniciou também entra nessa lista em até 15 minutos (confira no grupo se chegou antes de reenviar).",
      "Transação recebida e Transação enviada: avisos informativos de cada entrada e saída do Inter (quem mandou ou recebeu e o valor), segundos depois de cair, sem as transferências entre as contas da empresa. Para conciliar uma entrada pelo grupo, responda ao aviso chamando o bot (\"livrinho, pode dar baixa\"): ele acha a sugestão, propõe registrar o pix na diária ou dar baixa na cobrança, e só faz depois da confirmação. Pix para conciliar continua no sininho e no Financeiro.",
      "Em \"O que você quer receber\" cada pessoa liga ou desliga cada aviso e escolhe se ele vem também por push. Vem tudo ligado. O administrador decide, em \"Por grupo\", o que administradores e agentes podem receber, e o horário do resumo do dia.",
    ].join("\n"),
  },
  {
    id: "atendimento",
    area: "Primeiros passos",
    title: "Atendimento: o Livrinho Assistente no WhatsApp do cliente e a tela para a equipe assumir",
    keywords: [
      "atendimento", "atendimentos", "livrinho assistente", "estagiário", "estagiario", "whatsapp do cliente", "cliente no whatsapp", "chat do cliente",
      "protocolo", "número de atendimento", "encerramento automático", "encerrar sozinho", "mais alguma coisa", "assumir atendimento", "assumir", "encerrar atendimento", "devolver ao Livrinho",
      "cliente pediu atendimento", "falar com a equipe", "falar com humano", "humano", "menu do Livrinho", "opções do Livrinho", "responder cliente", "assinatura", "despedida", "modo cliente", "testar estagiário", "digitando", "visto", "lido", "tracinhos azuis", "mensagem lida", "avaliar estagiário", "conversas do Livrinho", "sla", "tempo de espera", "chatwoot", "inbox",
    ],
    text: [
      "O cliente escreve para o mesmo número do bot. Para o cliente ele é o \"Livrinho Assistente\" (\"Sou o Livrinho, assistente da Pista Livre\"), em tom profissional, e faz o que o portal faz, só da conta da pessoa: cobranças e link para pagar, extrato do aluguel, reembolso, pedido de manutenção, troca de óleo (quando é por conta dele), notas fiscais e chave pix. Pedido que grava algo (reembolso, manutenção, óleo, chave pix) só sai depois do \"sim\" do cliente, com km e foto do painel como no portal.",
      "Toda conversa nova gera um protocolo (ex.: 20261209-0007), guardado no sistema; o cliente não precisa saber. Quando o Livrinho resolve o pedido, ele pergunta \"Posso ajudar em mais alguma coisa?\"; se o cliente responde que não, agradece ou diz que era só isso, o Livrinho se despede e encerra na hora (\"Resolvido pelo Livrinho\"). Sem resposta a essa pergunta, fecha sozinho em 30 min; conversa só com o Livrinho parada por 2 h também fecha; com a equipe, depois de 24 h sem mensagem.",
      "Quando o cliente pede uma pessoa (ou o assunto não é do Livrinho: negociar dívida, devolução, acidente, multa, contrato), vai o aviso \"Atendimento solicitado\" no sininho e no grupo. Número sem cadastro também chama a equipe.",
      "Pedir uma pessoa de qualquer jeito (\"quero falar com um humano\", \"me passa pra um atendente\", \"chega de robô\") vale o mesmo que a opção 6 do menu: chama a equipe na hora, sem passar pela IA. Se a equipe já foi chamada, ele só avisa que já chamou. O menu que o Livrinho mostra é sempre o numerado, para o cliente responder só com o número.",
      "Operação › Atendimento (link: {gestao}/atendimento): a lista com o que está com o Livrinho, aguardando a equipe e os seus. Abra a conversa e toque em \"Assumir\": a partir daí o Livrinho fica quieto nessa conversa, e o grupo recebe \"Fulano assumiu\".",
      "Atendimento assumido é de quem assumiu: some da lista dos outros e ninguém toma o atendimento de outra pessoa. Quem é ADMIN vê todos os atendimentos (na aba \"Todos\"), mas o de outra pessoa só para ler: responder, assumir, devolver e encerrar ficam com quem assumiu, e abrir a conversa não marca as mensagens do cliente como lidas.",
      "Responda pela caixa de texto: a mensagem sai pelo número do Livrinho. Escrever num atendimento que não é de ninguém já o assume. Se a ponte falhar, a mensagem fica marcada com erro na conversa.",
      "Enquanto você escreve na caixa de texto, o cliente vê \"digitando…\" no WhatsApp (some uns segundos depois que você para). As mensagens dele ficam com os tracinhos azuis (lidas) quando alguém abre a conversa na tela, nunca só porque chegaram; o que o Livrinho responde ele mesmo marca como lido.",
      "Resposta pela tela sai assinada com o seu primeiro nome em negrito (\"*Karina, disse:*\"), para o cliente saber que agora é uma pessoa e não o Livrinho.",
      "A aba \"Livrinho\" mostra para toda a equipe tudo o que o Livrinho atendeu sozinho, aberto ou já encerrado, sem ninguém ter assumido. É ali que dá para ler as conversas e avaliar como ele está indo; o indicador \"Resolvidos pelo Livrinho\" dá a porcentagem.",
      "\"Devolver ao Livrinho\" continua o mesmo protocolo com o bot, visível de novo para todos. \"Encerrar atendimento\" aparece também enquanto o Livrinho está atendendo ou o atendimento aguarda a equipe, para fechar o que já foi resolvido sem precisar assumir. Ele fecha (com observação opcional) e, com \"Enviar despedida ao cliente\" ligado (padrão), o Livrinho agradece a conversa e diz que é só chamar; a próxima mensagem do cliente abre um protocolo novo.",
      "Quem responder pelo próprio celular do Livrinho (ou WhatsApp Web) também cala o bot naquela conversa: o atendimento passa para a equipe sozinho.",
      "Áudio do cliente aparece na conversa com o player: dá para ouvir ali mesmo. Embaixo vem o que o Livrinho entendeu (a transcrição); quando ele não conseguiu transcrever, o áudio continua lá para a equipe ouvir.",
      "Para testar o que o cliente vê: no privado do bot, mande \"modo cliente\" (seu número precisa estar no cadastro de um cliente, pode ser de teste). Por 2 horas o Livrinho te responde como responde o cliente, só com os dados desse cliente; \"modo equipe\" volta ao Livrinho da equipe.",
      "No topo da tela ficam os números do período (hoje, 7 ou 30 dias): quantos atendimentos, quantos o Livrinho resolveu sozinho, tempo até a equipe assumir, tempo até a primeira resposta, tempo até resolver, espera mais antiga agora e os assuntos mais pedidos. São números da equipe toda, sem separar por pessoa.",
    ].join("\n"),
  },
  {
    id: "painel-hoje",
    area: "Primeiros passos",
    title: "Painel › Hoje: quem cobrar, veículos parados e leads novos",
    keywords: [
      "hoje", "o que fazer hoje", "pendências", "pendencias", "pendências do dia", "quem cobrar", "quem cobrar hoje",
      "quem está devendo", "veículos parados", "motos paradas", "moto parada", "veículo disponível", "lead novo", "painel",
    ],
    text: [
      "Painel (a primeira tela da gestão) › bloco \"Hoje\", no topo: o que fazer agora, antes dos números e gráficos.",
      "\"Para cobrar\": as cobranças que vencem hoje e as já vencidas, do vencimento de hoje para as mais atrasadas, com o valor de hoje (multa e juros incluídos) e quantos dias de atraso. O nome abre a locação; \"Ver todas no Financeiro\" abre a fila inteira (Financeiro › Visão geral › A receber).",
      "\"Veículos parados\": os disponíveis, sem locação, que estão perdendo dinheiro. A placa abre o veículo.",
      "\"Locações ativas sem contrato assinado\": o veículo já está com o cliente e nenhum contrato da locação foi assinado (nem pelo Clicksign, nem anexado como assinado). O código abre a locação. Elas também saem no resumo diário das 8h e com o selo \"Sem assinatura\" na lista de locações.",
      "Embaixo, os leads novos que ainda esperam o primeiro contato (abre o CRM).",
    ].join("\n"),
  },
  {
    id: "retirada-do-veiculo",
    area: "Locação e contrato",
    title: "Registrar a retirada do veículo (o aluguel conta dela)",
    keywords: [
      "retirada", "registrar retirada", "entrega da moto", "cliente pegou a moto", "data da retirada",
      "ativar locação", "quando começa a cobrança", "entregou antes de assinar", "retirada antes da assinatura", "cobrança começa", "assinou e não pegou",
    ],
    text: [
      "O aluguel conta a partir da RETIRADA do veículo, não da assinatura nem do início do contrato: quem assina hoje e pega o veículo daqui a dois dias não paga esses dois dias.",
      "No pós-pago semanal/mensal o primeiro ciclo fecha no mesmo dia da semana (ou do mês) da retirada: retirou na sexta 13, a semana fecha na sexta 20 (R$ cheio, sem proporcional). No pré-pago e na diária o dia da retirada já conta.",
      "Na locação, \"Próximo vencimento\" mostra a próxima cobrança de aluguel em aberto, de verdade; sem cobrança emitida aparece \"Nenhuma cobrança em aberto\".",
      "Na locação, card Situação › \"Registrar retirada\": informe o dia em que o cliente levou o veículo (vem hoje). A locação fica Ativa e o veículo passa a Alugado. Depois de assinado e antes da retirada, o veículo fica Reservado.",
      "A vistoria de saída é opcional: o botão \"Fazer vistoria de saída\" abre a vistoria da locação; se ela já foi feita, fica ligada à retirada sozinha.",
      "Errou a data? Com a locação ativa, o mesmo card tem \"Corrigir retirada\". A 1ª cobrança proporcional e o acerto do aluguel usam essa data.",
      "Dá para registrar a retirada antes da assinatura do contrato, ou com data anterior a ela. Nesse caso, ao salvar, o sistema avisa e a locação mostra um aviso em amarelo (\"Veículo entregue sem o contrato assinado\" ou \"antes da assinatura\") até terminar.",
    ].join("\n"),
  },
  {
    id: "situacao-da-locacao",
    area: "Locação e contrato",
    title: "Situação da locação: falta pagar, próximo vencimento e total pago",
    keywords: [
      "quanto falta pagar", "falta pagar", "saldo devedor", "quanto ele deve", "está em dia", "em dia",
      "próximo vencimento", "proximo vencimento", "total pago", "quanto já pagou", "situação da locação",
      "locação cancelada", "cancelada com débito", "contrato reemitido",
    ],
    text: [
      "Abra a locação: logo abaixo do resumo aparecem três números, os mesmos do extrato do aluguel.",
      "\"Falta pagar\" (em vermelho, com \"em aberto desde\") quando há aluguel vencido sem pagamento; \"Em dia\" com \"pago até\" quando não há. Só conta o que já venceu.",
      "\"Próximo vencimento\": o valor e o dia do ciclo em curso. \"Total pago\": tudo o que entrou de aluguel (com o crédito, se sobrou adiantamento).",
      "Para ver dia a dia ou mês a mês, \"Ver extrato\" (ou o botão Extrato no topo da locação).",
      "Locação Cancelada ou Desistência não gera aluguel nem débito: o acerto fica zerado. Quando o contrato é cancelado e reemitido, a conta segue na locação nova.",
    ].join("\n"),
  },
  {
    id: "conciliar-pix",
    area: "Cobrança e financeiro",
    title: "Conciliar pix: o sistema sugere qual cobrança cada pix paga",
    keywords: [
      "conciliar", "concilio", "conciliar pix", "conciliação", "conciliacao", "conciliação bancária",
      "quem pagou esse pix", "pix para conciliar", "sugestão de baixa", "casar pix com cobrança",
    ],
    text: [
      "Financeiro › Visão geral › card \"Pix para conciliar\" (só aparece quando há sugestão): o sistema lê os pix que caíram no Inter nos últimos 15 dias e, pelo nome de quem pagou, sugere o que cada um paga.",
      "Locação diária → \"Registrar pix\" (vira pix recebido da locação e abate as diárias mais antigas). Semanal/mensal → \"Dar baixa\" na cobrança em aberto (de mesmo valor quando existe; \"valor diferente\" quando não). Os dois já vêm com o valor e o dia do pix; você confere e confirma — nada é baixado sozinho.",
      "\"Não é este\" descarta aquela sugestão (ela não volta, e aparece a próxima opção se houver). \"Ignorar pix\" tira o pix da lista para sempre (ex.: não é pagamento de aluguel).",
      "Pix entre as nossas contas e de quem não é cliente ficam de fora. Ao confirmar, o registro (pix recebido ou baixa) guarda qual pix do extrato foi usado: aquele pix some da lista e não pode ser usado de novo — se alguém tentar (outra pessoa, outra aba ou o Livrinho), o sistema avisa que ele já foi conciliado. Pix registrados à mão, sem passar pelo card, ainda somem quando há registro do mesmo cliente no mesmo dia e valor.",
      "Se o extrato do Inter vier incompleto (sem quem pagou), o card avisa: sem o nome do pagador não há como sugerir, então espere o banco voltar.",
    ].join("\n"),
  },
  {
    id: "contatos-de-emergencia",
    area: "Comercial",
    title: "Contatos de emergência do cliente",
    keywords: ["contato de emergência", "contatos de emergência", "mais de um contato", "segundo contato", "contato secundário", "parente do cliente", "referência do cliente", "telefone de recado"],
    text: [
      "Na ficha do cliente › Editar, seção \"Contatos de emergência\": \"Adicionar contato\" para cada pessoa (até 5), com nome, vínculo (mãe, cônjuge, amigo…), telefone e e-mail. Tudo opcional, mas telefone e e-mail preenchidos precisam ser válidos.",
      "O e-mail de cada contato recebe cópia das cobranças no Asaas, e os contatos aparecem como signatários possíveis na assinatura do contrato.",
      "Pelo Livrinho: \"adiciona a mãe do Cleiton, Maria, (21) 99999-0000, como contato de emergência\" — ele mostra a lista antes e depois e só grava depois do seu \"sim\".",
    ].join("\n"),
  },
  {
    id: "pre-cadastro",
    area: "Comercial",
    title: "Pré-cadastro: o cliente manda tudo o que o contrato precisa",
    keywords: [
      "pré-cadastro", "pre-cadastro", "vincular ao asaas", "cliente no asaas", "não vinculado", "precadastro", "link para gerar o contrato", "link do contrato",
      "mandar documentos", "enviar documentos", "cnh e comprovante", "comprovante de residência",
      "dados para o contrato", "link para o cliente se cadastrar", "ficha do cliente",
    ],
    text: [
      "Link do pré-cadastro: {cliente}/pre-cadastro — mande para quem já vai fechar (substitui a lista \"Dados para o Contrato\" do WhatsApp).",
      "Numa página só, a pessoa preenche os dados que o contrato usa (nome, CPF, nascimento, RG, estado civil, profissão, e-mail, telefone, endereço com CEP e o número, emissão e validade da CNH) e anexa a CNH (foto ou PDF da CNH digital) e o comprovante de residência — os dois obrigatórios —, mais até 3 documentos extras. CNH vencida é recusada na hora.",
      "Ao enviar: o cliente aparece em Operação › Clientes, com os documentos na ficha, e um lead entra no Comercial › CRM com a anotação do pré-cadastro. Se o CPF já era cliente, os dados não são sobrescritos (os documentos são anexados). Nada vai para o Asaas nesse momento.",
      "O cliente entra no Asaas sozinho quando a operação se compromete com ele: ao criar a locação (ou tirá-la do rascunho) e ao enviar um contrato para assinatura em que ele assina. Para vincular antes, na ficha do cliente, campo Asaas › \"Vincular ao Asaas\" (procura pelo CPF e, se não achar, cria lá com os dados daqui).",
      "Depois: crie a locação para o cliente e gere o contrato nela (a CNH já está no cadastro). Se a empresa tiver WhatsApp configurado, a pessoa termina mandando uma mensagem pronta para vocês.",
      "Link com campanha rastreada: acrescente ?ref=<código do link de campanha>.",
    ].join("\n"),
  },
  {
    id: "questionario",
    area: "Comercial",
    title: "Link que o cliente preenche (quero alugar / questionário)",
    keywords: [
      "link que o cliente preenche", "quero alugar", "formulário", "questionário", "cadastro pelo cliente",
      "dados do cliente", "link para mandar ao interessado", "lead duplicado", "preencheu duas vezes",
      "ainda não trabalho com aplicativo",
    ],
    text: [
      "Para quem ainda está conhecendo: a página \"Quero alugar\": {cliente}/quero-alugar — a pessoa deixa nome e telefone e segue para o questionário (qualificação, escolha do plano e cadastro com a CNH). Ao concluir, o cadastro do cliente nasce no sistema e a locação/contrato pode ser feita a partir dele. Para quem já vai fechar, o pré-cadastro ({cliente}/pre-cadastro) pede tudo o que o contrato precisa de uma vez.",
      "Outros links do mesmo fluxo:",
      "- Questionário direto (sem a página de entrada): {cliente}/questionario",
      "- Link de um lead específico: Comercial › CRM › abra o lead › \"Gerar link do questionário\" (fica guardado no lead, com validade).",
      "- Link de campanha rastreável (Instagram, panfleto…): Comercial › CRM › Links.",
      "Depois que o cliente envia: ele aparece em Operação › Clientes; crie a locação e gere o contrato nela.",
    ].join("\n"),
  },
  {
    id: "link-do-cliente",
    area: "Locação e contrato",
    title: "Link do cliente (portal da locação)",
    keywords: ["link do cliente", "portal", "área do cliente", "acesso do cliente", "cliente ver cobranças", "pix do cliente"],
    text: [
      "Na locação (Operação › Locações › abra a locação), botão \"Link do cliente\" no topo: copia o link do portal dessa locação para mandar ao cliente.",
      "No portal o cliente vê as cobranças com pix copia-e-cola, o contrato, faz vistoria, registra manutenção que pagou e pede reembolso. Login com e-mail ou CPF; a senha inicial é o CPF.",
      "Para ver como o cliente vê: botão \"Ver como cliente\" na locação.",
      "Endereço do portal: {cliente}",
    ].join("\n"),
  },
  {
    id: "gerar-contrato",
    area: "Locação e contrato",
    title: "Gerar o contrato da locação",
    keywords: [
      "gerar contrato", "contrato", "minuta", "pdf do contrato", "editar contrato", "modelo de contrato", "revisar contrato", "revisei os termos",
      "corrija antes de gerar", "contrato bloqueado", "não deixa gerar o contrato", "a preencher", "assinatura repetida", "campo em branco no contrato",
      "cliente cuida do óleo no contrato", "nome em minúscula", "revisão por ia", "justificativa", "apontamento da ia", "risco jurídico",
    ],
    text: [
      "Operação › Locações › abra a locação › seção Contratos › \"Gerar contrato\" → escolha o modelo → o texto abre no editor (dá para ajustar à mão ou pedindo ao assistente) → gere o PDF.",
      "Antes do PDF abre a revisão: o resumo do combinado na locação (valor e periodicidade, forma de pagamento, prazo, caução) e os pontos em que o texto diz outra coisa (ex.: \"por semana\" numa locação mensal, data de fim que não aparece). Só gera depois de marcar \"Revisei os termos\"; fica registrado quem revisou e quando.",
      "Desde 07/12/2026 a revisão BLOQUEIA: com qualquer problema, o contrato não é gerado nem vai para assinatura (não existe mais \"seguir mesmo assim\"). Além do combinado, ela barra: texto provisório (\"[a preencher]\", \"XXX\", \"a definir\"), dado em branco (\"Brasileiro(a), , ,\", \"nº ,\"), dado obrigatório vazio no cadastro do cliente, do veículo ou do condutor adicional (RG, estado civil, profissão…), nome com palavra em minúscula (\"miranda\"), condutor adicional que não aparece no texto, assinaturas repetidas (não escreva linhas de assinatura no texto: o sistema põe o bloco certo no fim) e a troca de óleo do lado errado (o texto tem de seguir a regra de manutenção da locação: \"Cliente cuida do óleo\" → por conta do LOCATÁRIO; \"Empresa arca\" → da LOCADORA).",
      "Revisão por IA (com a IA ligada em Empresa › Integrações): na mesma tela, a IA lê o contrato inteiro procurando incoerências (cláusulas que se contradizem, referência a cláusula errada, valor por extenso diferente do número, dado de outra pessoa ou veículo, algo diferente do combinado) e, só nos trechos que mudaram em relação ao modelo, risco jurídico (cláusula abusiva, penalidade desproporcional, retomada sem via legal). Cada apontamento cita o trecho. \"Bloqueia\": corrija o texto ou escreva por que segue assim — a justificativa fica registrada no contrato com quem e quando. \"Aviso\" não impede. Se a IA estiver fora do ar, o contrato não trava (as regras fixas continuam valendo). O custo aparece em Uso da IA como \"Revisão do contrato (IA)\".",
      "Como resolver: dado do cadastro se corrige no cadastro (cliente, veículo, locação) e o contrato é gerado de novo; texto se corrige no editor. No modelo, a cláusula de óleo pode trocar sozinha com a variável \"Cliente cuida do óleo\" ({{#if rental.customerPaysOil}}…{{else}}…{{/if}}).",
      "Precisa da CNH válida do cliente (número, emissão e validade): o fluxo pede se faltar.",
      "O PDF entra na locação com o tipo \"Contrato de Locação\" e, quando é assinado, passa sozinho para \"Contrato de Locação Assinado\" (o mesmo vale para \"Contrato\" → \"Contrato assinado\"). Locação que já tem contrato mostra \"Reemitir contrato\": quando o novo for assinado, o anterior do mesmo tipo fica marcado como \"Revogado\" (outros tipos, como um termo, não são tocados).",
      "Locação retroativa (lançada como histórico) não gera contrato.",
      "Modelos de contrato: Configurações › Modelos.",
    ].join("\n"),
  },
  {
    id: "assinatura",
    area: "Locação e contrato",
    title: "Mandar o contrato para assinatura",
    keywords: ["assinatura", "assinar", "clicksign", "enviar para assinatura", "assinado", "signatários", "enviando para assinatura", "envio falhou"],
    text: [
      "Com o contrato gerado: na locação, seção Contratos, botão \"Enviar para assinatura\" no contrato. Abre a revisão (o combinado e o que o texto diz de diferente), a escolha de como o cliente recebe (WhatsApp por padrão quando tem telefone, ou e-mail) e \"Revisei os termos\"; depois, no pedido, inclua quem mais assina e solicite. Fica registrado quem revisou e quem enviou. Contrato em que a revisão acha problema não é enviado (nem pelo pedido de assinatura): gere um novo depois de corrigir.",
      "O acompanhamento de todos os pedidos fica em Operação › Assinaturas (reenviar, cancelar, ver quem já assinou).",
      "Enquanto o pedido aparece \"Enviando para assinatura\", o sistema está falando com o Clicksign: clicar de novo não manda duas vezes. Se o envio falhar, o pedido volta para \"Rascunho\" com o motivo; corrija e clique em \"Enviar\" de novo (o envelope que já tinha sido criado é aproveitado, sem duplicar).",
      "Quando todos assinam, o contrato fica \"Assinado\" na locação e o veículo passa a \"Alugado\".",
    ].join("\n"),
  },
  {
    id: "condutor-adicional",
    area: "Locação e contrato",
    title: "Condutor adicional (devedor solidário)",
    keywords: ["condutor adicional", "segundo condutor", "outro condutor", "devedor solidário", "responsável financeiro", "fiador", "avalista", "pai como condutor", "incluir condutor", "adicionar condutor", "taxa de condutor", "dispensar taxa", "tirar taxa do condutor"],
    text: [
      "Na locação, card \"Condutores adicionais\" › \"Incluir condutor\": escolha um cliente que já existe (pode ser cliente de outra locação) ou cadastre a pessoa na hora (pré-cadastro com nome, CPF, contato, CNH e endereço). Pode haver vários.",
      "O condutor adicional pode dirigir o veículo e é devedor solidário: responde junto com o locatário pelo aluguel, multas, avarias e franquia do período em que está incluído.",
      "Precisa de CNH válida (número, emissão e validade). Pontos e multas na CNH não importam.",
      "A taxa de inclusão (padrão R$ 50,00, dá para mudar ou zerar) é cobrada UMA vez, na próxima cobrança de aluguel emitida, numa linha própria da descrição (\"Condutor adicional — FULANO: R$ 50,00\"). Ela não conta como aluguel no extrato.",
      "Dispensar a taxa: enquanto ela ainda não entrou em cobrança, o card mostra \"Dispensar taxa\" (ou peça ao Livrinho). Use quando o valor do condutor já foi embutido no aluguel mensal, para não cobrar duas vezes. A taxa que já entrou numa cobrança se ajusta na própria cobrança.",
      "Não dá para remover um condutor adicional depois de incluído.",
      "Depois de incluir, gere o contrato de novo: ele sai com o bloco do condutor, as cláusulas de solidariedade e uma linha de assinatura para cada um. Se já havia um rascunho do contrato aberto, ele é refeito a partir do modelo com o condutor (o texto anterior fica no histórico do rascunho: dá para desfazer e reaplicar os ajustes). Se o rascunho não puder ser refeito, a inclusão vale e aparece um aviso em amarelo pedindo para refazer o rascunho; a revisão do contrato bloqueia um texto em que falte o nome de algum condutor adicional. O Livrinho monta e ajusta esse contrato com ou sem condutor, como qualquer outro. No envio para assinatura, os condutores entram sozinhos como devedores solidários.",
      "Pelo Livrinho: mande os documentos da pessoa no chat e peça para incluir como condutor adicional da locação; ele cadastra e prepara a inclusão para você confirmar.",
    ].join("\n"),
  },
  {
    id: "nova-locacao",
    area: "Locação e contrato",
    title: "Criar uma locação",
    keywords: ["nova locação", "criar locação", "feriado", "vencimento no feriado", "alugar moto", "cadastrar locação", "locação retroativa", "parcelas da caução", "caução parcelada", "emitir caução", "cobrar caução", "caução automática", "cobrança automática da caução", "parcela da caução"],
    text: [
      "Operação › Locações › \"Nova locação\": cliente, veículo, início, valor e periodicidade (diária/semanal/mensal), forma de pagamento, vencimento (pós ou pré-pago) e caução.",
      "Caução parcelada (entrada + saldos): cada linha tem descrição, valor e vencimento, e cada parcela vira uma cobrança própria (não vai junto com o aluguel). Para cobrar, na locação, card Caução › \"Emitir cobrança\": emite só o que ainda não foi cobrado (o que já foi, mesmo em outra data com o mesmo valor, aparece como \"cobrança emitida\").",
      "No mesmo card, \"Cobrança automática\" › Ligar: as próximas parcelas saem sozinhas, 3 dias antes de vencer (pelo mesmo canal do aluguel, Asaas ou fora dele). Parcela vencida que nunca foi cobrada fica com a equipe (botão \"Emitir cobrança\").",
      "A descrição de cada cobrança é numerada pelo sistema, não pelo texto digitado: \"CAUÇÃO — PARCELA 2/4\". A entrada já paga sai como \"Entrada\" e as parcelas contam sem ela; entrada ainda não paga conta como parcela (\"Parcela 1/5 (entrada)\").",
      "Ao habilitar a cobrança automática, se a data da 1ª cobrança não cai no dia combinado na locação, o diálogo avisa (as cobranças seguem de 7 em 7 dias a partir dessa data).",
      "Vencimento que cai em domingo ou feriado nacional (semanal, mensal) vai para o PRÓXIMO dia útil, como nos bancos, e a cobrança continua valendo pelo ciclo da data original (ex.: semana que vence em 20/11, Consciência Negra, vence em 21/11 — quem paga no dia 20 não leva multa). Vale para a 1ª cobrança e para as automáticas; o diálogo de habilitar avisa.",
      "As parcelas da caução seguem a mesma regra: a que cai em domingo ou feriado vence no próximo dia útil (o card mostra \"20/11/2026 · vence 21/11/2026\") e a cobrança fica como referente à data da parcela.",
      "Locação antiga, só para histórico: marque como retroativa.",
      "O veículo acompanha a locação: Em contratação (nada pago antes da assinatura), Reservado (algo pago antes de assinar, ou assinado e ainda não retirado), Alugado (retirado), Disponível (encerrada).",
    ].join("\n"),
  },
  {
    id: "cobranca-automatica",
    area: "Cobrança e financeiro",
    title: "Cobrança automática do aluguel",
    keywords: ["cobrança automática", "habilitar cobrança", "automação", "gerar cobranças sozinho", "primeira cobrança", "proporcional", "dias de antes", "dias sem cobrança", "emitir perto do vencimento", "não gerar cobrança agora", "antecedência", "quando a cobrança sai"],
    text: [
      "Na locação, card \"Cobrança automática\" › \"Habilitar\": escolha por onde cobrar (Asaas, com fatura e pix; ou fora do Asaas, no pix da empresa) e a data da 1ª cobrança.",
      "Se a locação começou no meio do ciclo (pós-pago), o diálogo oferece a 1ª cobrança proporcional (só os dias) ou inteira.",
      "Se a 1ª cobrança fica a MAIS de um ciclo do início (começou 13/11, a 1ª semanal vence 23/11), o diálogo oferece cobrar todos os dias (ex.: \"11 dias · R$ 707,14\": a semana e os dias desde o início, numa cobrança só) ou \"Só o ciclo\" — nesse caso avisa quais dias ficam sem cobrança, porque a automação não volta atrás.",
      "Quando a 1ª cobrança sai: \"Emitir agora\" cria a cobrança na hora (o cliente já recebe a fatura); \"Perto do vencimento\" liga a automação e deixa a 1ª cobrança para sair sozinha na antecedência, como as seguintes. O card mostra o dia em que ela vai sair.",
      "No mensal, o dia do vencimento é o da 1ª cobrança. Depois o sistema emite cada cobrança sozinho, com antecedência: a diária no próprio dia, a semanal 3 dias antes e a mensal 10 dias antes do vencimento.",
    ].join("\n"),
  },
  {
    id: "fim-do-contrato",
    area: "Cobrança e financeiro",
    title: "Fim do contrato: cobrança até a data de fim",
    keywords: ["fim do contrato", "data de fim", "contrato acabou", "prazo vencido", "contrato vencido", "renovar contrato", "estender locação", "última semana", "cobrança parou", "parou de cobrar", "termina em", "contrato acabando"],
    text: [
      "Locação com data de fim: a cobrança automática cobra até ela e para. A última semana ou o último mês sai proporcional aos dias até o fim (ex.: semanal de R$ 350 que acaba no 4º dia da semana: R$ 200) e vence no dia do fim (domingo ou feriado vai para o próximo dia útil). Sem data de fim, nada muda.",
      "O card \"Cobrança automática\" mostra \"Cobra até dd/mm/aaaa\". Sete dias antes do fim a equipe recebe o aviso \"Contrato acaba em 7 dias\" (sininho/push, em Configurações › Notificações › Contrato perto do fim).",
      "Chegou o fim e a locação continua ativa: ela fica com o selo \"Prazo vencido\", a cobrança fica parada e, no dia seguinte, sai o aviso \"Contrato acabou: cobrança parada\". Decida: encerrar a locação (devolução) ou estender a data de fim.",
      "Para estender (renovar), edite a locação e mude a data de fim (ou deixe em branco). Se o contrato já tinha acabado, as semanas/meses entre o fim antigo e hoje saem cobrados na hora, ao salvar, e a série segue do dia seguinte ao fim antigo. Se a última semana já tinha saído proporcional, \"Valores da locação\" ganha um trecho a partir do dia seguinte ao fim antigo: é o ciclo novo, para o extrato contar as mesmas semanas que a cobrança. Estendendo antes do fim, nada muda: a cobrança só não para.",
      "Contrato novo para a renovação (aditivo ou contrato novo) é à parte: gere ou anexe e mande para assinatura como qualquer documento.",
    ].join("\n"),
  },
  {
    id: "nova-cobranca",
    area: "Cobrança e financeiro",
    title: "Emitir cobrança (PIX ou cartão)",
    keywords: ["nova cobrança", "cobrança avulsa", "emitir cobrança", "parcelar", "caução", "cobrar multa", "boleto", "pix", "cartão", "forma de pagamento", "pagar no portal"],
    text: [
      "Na locação, seção Cobranças › \"Nova cobrança\"; sem locação, Financeiro › Visão geral › \"Emitir cobrança\" (ou na ficha do cliente). Escolha finalidade, forma, valor e vencimento.",
      "Forma PIX: o cliente paga por PIX (no Asaas a cobrança sai como boleto, que já vem com o PIX; o aluguel da diária sai só PIX).",
      "Forma Cartão de crédito: a mesma cobrança, mas o link de pagamento também aceita cartão. Só à vista, a menos que você marque \"Aceitar parcelamento\" (aí parcela, com os juros por conta do cliente). Cobrança pequena: deixe sem parcelar.",
      "\"Repassar taxas\" (ligado por padrão, aparece com o cartão): as taxas e os juros do cartão vão para o cliente. Desligado, ele paga só o valor da cobrança, mesmo parcelando, e a taxa fica com a empresa. Ligado, aparecem duas caixas: \"Parcelamento\" (repassa o que o parcelado cobra a mais que o à vista, vem marcada) e \"Antecipação\" (repassa a taxa de antecipação de Configurações; vem DESMARCADA — marque só na venda que vocês forem antecipar). Em Juros do cartão, o exemplo mostra quanto vocês recebem sem antecipar e antecipando.",
      "Não existe mais \"Parcelar em várias vezes\": quem quiser parcelar paga no cartão. A caução parcelada continua pelo card Caução.",
      "No portal, cada cobrança em aberto tem o botão \"Pagar\", que abre o checkout (PIX, ou cartão se a cobrança aceitar).",
      "Se o Asaas não responder na hora de emitir, a cobrança fica reservada aqui (não some nem duplica): \"Sincronizar do Asaas\" acha a que chegou lá e liga as duas; a que não chegou é desfeita, e os descontos e taxas de condutor que ela levava voltam a ficar pendentes.",
      "Uma cobrança de aluguel por dia de vigência: dois cliques ou o robô ao mesmo tempo não criam duas. Para emitir outra do mesmo dia de propósito, use \"Emitir mesmo assim\".",
    ].join("\n"),
  },
  {
    id: "recebimento",
    area: "Cobrança e financeiro",
    title: "Registrar pagamento feito fora do Asaas / dar baixa",
    keywords: ["dar baixa", "dou baixa", "baixa no pix", "pix caiu", "pagou no pix", "registrar recebimento", "pagamento por fora", "recebi em dinheiro", "pix recebido", "baixa"],
    text: [
      "Cobrança que existe e foi paga por fora: na linha da cobrança › Opções › \"Dar baixa\" (no Asaas vira \"recebida em dinheiro\").",
      "Pagamento que não tinha cobrança: na locação, \"Registrar recebimento\".",
      "Pix que caiu no Inter: o card \"Pix para conciliar\" (Financeiro › Visão geral) já sugere a baixa ou o pix recebido certo, com valor e dia preenchidos — é só conferir e confirmar.",
      "Na diária, pix que o cliente mandou: \"Registrar pix recebido\" (valor + dia) — abate da diária mais antiga.",
      "A fila do que venceu e segue em aberto: Financeiro › Visão geral › A receber.",
    ].join("\n"),
  },
  {
    id: "regras-do-aluguel",
    area: "Cobrança e financeiro",
    title: "Abonos, descontos, dias sem cobrança, trocar vencimento, valores no tempo",
    keywords: ["abonar", "abono", "desconto", "domingo", "dias sem cobrança", "trocar vencimento", "mudar valor", "reajuste", "contar a partir de"],
    text: [
      "Tudo na locação, no card de conciliação/cobrança do aluguel:",
      "- \"Dias abonados\": dias específicos que não cobram. Na diária some a diária; no semanal/mensal some a fração do dia (valor ÷ dias do ciclo). Ex.: locação mensal encerrada com o veículo devolvido cedo no último dia: abone esse dia.",
      "- \"Dias sem cobrança\": dias da semana que não cobram na diária (domingo, por padrão).",
      "- \"Descontos no aluguel\": valor abatido (ex.: manutenção paga pelo locatário).",
      "- \"Trocar vencimento\": outro dia ou outro ciclo, com o período quebrado cobrado proporcional. Locação que ainda não teve nenhuma cobrança de aluguel conta desde o início (nenhum dia fica de fora) e o ciclo novo pode começar ali: mensal desde terça 08/12 virando semanal de segunda = a semana de 08 a 14/12 vence na segunda 14/12. Com a cobrança automática ligada, o que já está devido sai na hora.",
      "- \"Valores da locação\": novo valor a partir de uma data.",
      "- \"Contar a partir de\": de quando a conciliação começa a contar.",
    ].join("\n"),
  },
  {
    id: "regras-de-cobranca",
    area: "Cobrança e financeiro",
    title: "Regras de cobrança: multa de 2% e juros de 1% ao mês",
    keywords: [
      "multa", "multa por atraso", "juros", "juros de mora", "regras de cobrança", "quanto de multa",
      "2%", "cdc", "multa abusiva", "diária tem multa", "multa a mais", "devolver multa", "desconto na próxima cobrança",
    ],
    text: [
      "Toda cobrança nova sai com multa de 2% e juros de 1% ao mês, contados por dia a partir do primeiro dia de atraso. Veja em Configurações › Regras de cobrança.",
      "Aluguel na diária não tem multa nem juros: o valor da diária já embute o atraso.",
      "A cláusula de atraso dos modelos de contrato lê a mesma regra (variáveis \"Multa por atraso\" e \"Juros ao mês\"), então contrato novo e cobrança nunca discordam. Contrato já gerado guarda o texto da época; a revisão antes de enviar para assinatura avisa se a multa escrita for outra.",
      "Até 21/11/2026 a multa era 10%. Cada cobrança guarda a multa com que foi emitida, então cobranças antigas podem mostrar 10%.",
      "Financeiro › card \"Multas acima da regra\" (só aparece quando há alguma; só cobranças de locações em andamento): cobrança em aberto com 10% tem \"Ajustar para 2%\" (muda no Asaas também); cobrança vencida com 10% não pode mais ter a multa mudada no Asaas, mas tem \"Descontar na próxima cobrança\" com a diferença da multa (ex.: R$ 400 com 10% → R$ 32), adiantada — se depois for paga com 10%, aparece como já descontada e não desconta de novo (os juros de 1% ao mês continuam sobre o valor original); \"Descontar todos\" dá de uma vez todos os descontos do card; cobrança paga com 10% mostra quanto foi cobrado, quanto seria pela regra e quanto devolver, com \"Descontar na próxima cobrança\".",
      "Ao descontar, se a próxima cobrança de aluguel da locação já existe, o valor dela cai na hora; se ainda não, o robô a emite já com o desconto. Entra também um desconto no aluguel do mesmo valor (\"Ajuste da multa de dd/mm (2%)\"), que aparece no extrato, e a descrição da cobrança no Asaas ganha uma linha por desconto (\"Desconto referente ao ajuste da multa de dd/mm (2%): R$ x\"). Cada cobrança só é descontada uma vez. O Livrinho também lista e propõe o desconto (com confirmação).",
    ].join("\n"),
  },
  {
    id: "saldo-de-locacao-encerrada",
    area: "Cobrança e financeiro",
    title: "Saldo de locação encerrada: aparece nos débitos do cliente e pode ser transferido",
    keywords: [
      "locação encerrada com saldo", "encerrou devendo", "saldo da locação encerrada", "transferir saldo",
      "transferir para débito", "virar débito", "débitos do cliente", "acordo", "parcelar o saldo", "aluguel em aberto",
      "quanto o cliente deve", "saldo devedor do cliente",
    ],
    text: [
      "Locação encerrada com aluguel em aberto aparece sozinha na ficha do cliente, card \"Débitos do cliente\", como \"Aluguel em aberto · LOC-…\". O valor é o do extrato da locação, calculado na hora, e entra no saldo devedor do topo.",
      "Não é um débito gravado: pix registrado, baixa ou link de \"Cobrar o saldo devedor\" pagos na locação diminuem essa linha sozinhos.",
      "Para tirar o saldo da locação (acordo, ou abater pela diária de uma locação nova), clique \"Transferir para débito\" na linha. O sistema cria um débito \"Acerto de contas\" com o saldo e lança na locação um desconto do mesmo valor (\"Saldo transferido para débito do cliente\"). A locação zera e o valor fica só no débito.",
      "O débito transferido mostra de qual locação veio e o valor dele não se edita. Para desfazer, exclua o débito: o desconto sai junto e o saldo volta para a locação. O desconto também não sai pela tela de descontos.",
      "O desconto da transferência não é dinheiro que entrou, então não abate a parte de débito das diárias (um sinistro não baixa por causa dele).",
      "Pergunte ao Livrinho \"quanto o Fulano deve?\": ele responde com os mesmos números do card (saldo devedor total, aluguel em aberto das encerradas pelo extrato e cada débito com o que já foi pago e o que falta). A soma das cobranças em aberto pode ser maior que o aluguel em aberto do extrato, porque o extrato desconta abonos, dias sem cobrança e descontos.",
    ].join("\n"),
  },
  {
    id: "extrato",
    area: "Cobrança e financeiro",
    title: "Extrato do aluguel para o cliente",
    keywords: ["extrato", "quanto o cliente deve", "saldo devedor", "conciliação", "pdf do extrato", "falta pagar"],
    text: [
      "Na locação, botão \"Extrato\" (topo): o que venceu, o que foi pago e quanto falta; dá para exportar em PDF para mandar no WhatsApp. Dois modelos: saldo devedor (padrão) e dia a dia.",
      "O cliente vê o mesmo extrato no portal.",
    ].join("\n"),
  },
  {
    id: "reembolso",
    area: "Cobrança e financeiro",
    title: "Reembolsos",
    keywords: [
      "reembolso",
      "devolver dinheiro",
      "manutenção paga pelo cliente",
      "recusar reembolso",
      "aprovar reembolso",
      "vincular manutenção ao reembolso",
      "criar manutenção do reembolso",
      "reembolso aguardando pagamento",
      "marcar reembolso como pago",
      "anexar ao reembolso",
      "anexar recibo no pedido de reembolso",
      "cliente esqueceu o recibo do reembolso",
      "anexar no pedido do cliente",
      "km do reembolso",
      "foto do hodômetro obrigatória",
    ],
    text: [
      "O cliente pede no portal, diz o motivo e manda os anexos (recibo, nota). Desde 30/11/2026 o km que está no painel e a foto do painel (hodômetro) são obrigatórios no pedido; os pedidos de antes continuam valendo sem eles. Desde 28/12/2026 também são obrigatórios a nota fiscal ou recibo e o comprovante de pagamento, no portal e no WhatsApp (no reembolso de uma manutenção que ele já registrou, a nota é a da manutenção e falta só o comprovante). O km aparece no card do pedido. O pedido aparece em Operação › Reembolsos, em \"Aguardando análise\", e chega o aviso \"Reembolso pedido\" (sininho e, se marcado em Integrações › WhatsApp › Avisos no grupo, no grupo).",
      "Para aprovar, ligue o pedido a uma manutenção — é obrigatório: \"Já registrada\" (o sistema sugere as do veículo com o mesmo valor ou data próxima), \"Criar nova\" (cria a manutenção a partir do pedido; os anexos vão junto) ou \"Outro gasto\" (não é manutenção: diga o motivo).",
      "Faltou o recibo e o cliente mandou por fora (WhatsApp)? A equipe anexa no próprio pedido, sem recusar: no card do reembolso, \"Anexar\" (clique, arraste ou cole o arquivo e escolha o tipo: recibo, nota fiscal, comprovante, orçamento, foto). Vale em qualquer situação do pedido, e o cliente vê o anexo no portal. Pelo Livrinho: mande o arquivo (ou responda à foto no grupo) e peça \"anexa isso no pedido de reembolso do Fulano\"; ele mostra a prévia e pede o seu \"sim\".",
      "Aprovar não move dinheiro: o pedido vai para \"Aprovados · aguardando pagamento\". Faça o pix por fora (Asaas ou banco) e clique em \"Marcar como pago\" com a data e o valor. Se já pagou, marque \"Já paguei por fora\" no próprio diálogo de aprovar.",
      "Avisar o cliente no WhatsApp: ao marcar como pago, deixe ligado \"Avisar no WhatsApp\" e o Livrinho Assistente manda ao cliente, no privado, o valor, o dia e os comprovantes que vocês anexaram (as fotos que o cliente mandou não vão). Reembolso já pago e não avisado tem o botão \"Avisar no WhatsApp\" no card; dá para avisar de novo.",
      "Recusar (com o que faltou) vale em análise ou aprovado e ainda não pago; o cliente vê o motivo e pode pedir de novo.",
      "Pelo Livrinho (tela, WhatsApp ou MCP): responda ao aviso no grupo, por exemplo \"@estagiario cria a manutenção a partir desse\". Ele vê os anexos do pedido (inclusive a foto do hodômetro) sem precisar reenviar, monta a manutenção e pede o seu \"sim\"; também aprova ligando a uma existente, marca como pago e recusa.",
      "Pedido esperando análise há mais de 24 h entra no resumo das 8h.",
    ].join("\n"),
  },
  {
    id: "vistoria-manutencao",
    area: "Locação e contrato",
    title: "Vistorias e manutenções",
    keywords: ["vistoria", "fotos da moto", "fotos da vistoria", "quilometragem", "km", "km da moto", "manutenção", "oficina", "troca de óleo", "quem pagou", "paga pelo cliente", "corrigir manutenção", "ajustar manutenção", "km do painel", "km obrigatório", "km opcional", "manutenção sem km", "foto do hodômetro"],
    text: [
      "Frota › Vistorias e Frota › Manutenções (também nas telas do veículo e da locação). O cliente pode fazer vistoria e registrar manutenção pelo portal.",
      "O km atual do veículo vem da vistoria ou manutenção mais recente.",
      "Quando o cliente informa um km maior num pedido ainda aberto (reembolso pendente ou pedido de manutenção aberto), a Frota mostra esse número embaixo do km atual, como \"informado pelo cliente, não conferido\". Ele vira o km do veículo quando o pedido é aprovado como manutenção nova (ou numa vistoria).",
      "O km do painel e a foto do hodômetro são opcionais quando a equipe registra ou edita uma manutenção (desde 29/12/2026): na tela, pelo Livrinho e ao aprovar um reembolso criando a manutenção. Sem o km, a manutenção não atualiza o km do veículo nem entra no R$ por km. Quando ela resolve um pedido de manutenção, o km e a foto do pedido já vão junto. No portal, a manutenção que o cliente pagou e registra continua pedindo os dois, porque dela sai o reembolso; a troca de óleo dele, não.",
      "O assistente também registra manutenção (inclusive antiga) e lança débito do cliente, como multa: mande o recibo e diga o que foi; ele mostra a prévia e só grava depois do seu \"sim\". Se já existir uma igual (mesmo dia e valor), ele avisa em vez de duplicar.",
      "Toda manutenção diz \"Quem pagou\" a oficina (desde 09/12/2026): Empresa, Cliente (com reembolso) ou Cliente (sem reembolso). Na tela de nova manutenção e na edição o padrão é Empresa; a que o cliente registra no portal entra como Cliente (com reembolso) — ou sem reembolso quando a locação está em \"Cliente cuida do óleo\" —, a troca de óleo do cliente entra como Cliente (sem reembolso) e a criada ao aprovar um reembolso, como Cliente (com reembolso). É esse campo (e a situação do reembolso) que a análise de manutenção, o repasse do parceiro e o resultado por cliente usam; antes o sistema deduzia de quem tinha registrado.",
      "Faltou algo numa manutenção já registrada (o km do painel, o valor certo, a oficina, um recibo)? Mande para o assistente: ele ajusta a mesma manutenção (prévia com o antes → depois, e só grava depois do seu \"sim\"). Liberar em Configurações › Integrações › Permissões: \"Ajustar manutenção já registrada\".",
    ].join("\n"),
  },
  {
    id: "pedido-de-manutencao",
    area: "Locação e contrato",
    title: "Pedidos de manutenção",
    keywords: [
      "pedido de manutenção", "pedir manutenção", "subir pedido de manutenção", "cliente pediu manutenção",
      "cliente viu que precisa", "precisa trocar", "trocar a relação", "trocar o óleo", "manutenção pendente",
      "manutenção prevista", "intenção de manutenção", "dispensar pedido", "virou manutenção",
      "cliente pagou a manutenção", "cliente arcou com a manutenção", "pago pelo cliente",
      "pedido preventivo", "pedido corretivo", "manutenção preventiva", "manutenção corretiva", "revisão por km",
    ],
    text: [
      "Pedido de manutenção é o que alguém viu que o veículo precisa e ainda NÃO foi feito (\"preciso trocar o óleo\", \"o cliente viu que precisa trocar a relação\"). Manutenção já feita continua em \"Nova manutenção\".",
      "Quem registra: o cliente, no portal (na locação, \"Pedir manutenção\"); a equipe, na tela do veículo (card \"Pedidos de manutenção\" › \"Registrar pedido\"); ou o Livrinho, no chat ou no grupo do WhatsApp (\"@estagiario o cliente da TUJ4I72 viu que precisa trocar a relação\", mandando a foto do painel).",
      "O km do painel e a foto do hodômetro são obrigatórios. A locação ativa do veículo (o cliente) é ligada sozinha.",
      "Desde 05/12/2026 todo pedido tem um tipo: Preventiva (revisão por km: o cliente está chegando nos 5.000 km e avisa antes, para a equipe agendar) ou Corretiva (algo quebrou ou deu problema, ex.: bateu e quebrou o guidom). No portal o cliente escolhe o tipo e lê a diferença; os pedidos antigos ficam sem tipo. Pelo Livrinho, diga qual é (\"preventiva\" ou \"corretiva\"); se não der para saber pela conversa, ele pergunta.",
      "A equipe recebe o aviso \"Pedido de manutenção\" no sininho e no push (quem registrou não é avisado), e os pedidos em aberto entram no resumo das 8h.",
      "Onde aparece: sempre na tela do veículo; na locação, no card Manutenções, com o aviso \"Cliente pediu manutenção\"; e em Frota › Manutenções, no card \"Pedidos em aberto\".",
      "Para fechar: \"Virou manutenção\" abre a manutenção nova já preenchida (ou ligue a uma que já existe) e copia o km e a foto do painel para ela; \"Cobrar do cliente\" lança o débito ligado ao pedido; \"Dispensar\" pede o motivo (cliente desistiu, não precisava). Dá para ter manutenção e débito no mesmo pedido.",
      "Pelo Livrinho: \"quais pedidos de manutenção estão abertos?\", \"registra a manutenção desse pedido\" ou \"dispensa esse pedido, o cliente desistiu\". Ele mostra a prévia e só grava depois do seu \"sim\". Registrar e resolver pedido já vêm ligados para a equipe (dá para desligar em Configurações › Integrações › Permissões).",
      "Quando é o cliente quem paga a oficina, é ele quem cobra de nós (reembolso), e não o contrário: no portal, ao registrar a manutenção que pagou, ele marca \"Esta manutenção resolve o seu pedido?\" e o pedido fecha sozinho; depois pede o reembolso. Se ele pediu o reembolso sem ligar ao pedido, a tela de aprovação do reembolso sugere \"Resolve o pedido de manutenção\" e o pedido fecha junto com a aprovação.",
      "Pedido que virou manutenção paga pelo cliente mostra \"Pago pelo cliente\" e a situação do reembolso, no lugar de \"Cobrar do cliente\".",
      "Por enquanto é só registro: não tem prazo nem cobrança automática.",
    ].join("\n"),
  },
  {
    id: "regra-de-manutencao",
    area: "Locação e contrato",
    title: "Regra de manutenção: cliente cuida do óleo",
    keywords: [
      "regra de manutenção", "cliente cuida do óleo", "cliente paga o óleo", "troca de óleo pelo cliente",
      "registrar troca de óleo", "nota e comprovante da troca de óleo", "trocas de óleo", "histórico de cuidados", "cuidou bem do veículo",
      "trocou o óleo direitinho", "tirar reembolso do cliente", "esconder reembolso", "sem reembolso",
      "pode pedir reembolso", "liberar reembolso na locação", "onde o cliente registra a troca de óleo", "banner da troca de óleo",
      "contrato do felipe", "óleo atrasado", "ligar regra do óleo", "mudar regra de manutenção", "fidelidade transferência do veículo",
    ],
    text: [
      "Cada locação tem uma regra de manutenção (desde 05/12/2026). \"Empresa arca com a manutenção\" é a de sempre: o cliente registra o que pagou e pede reembolso. \"Cliente cuida do óleo\" é para o contrato em que o cliente paga as trocas de óleo e as corretivas, e a empresa só a revisão por km e o desgaste natural.",
      "Para mudar: na locação, card \"Histórico de cuidados\" › \"Regra de manutenção\", ou peça ao Livrinho (\"liga cliente cuida do óleo na LOC-…\"; ele mostra a prévia e só muda quando você confirmar). Só muda o que o portal mostra dali em diante; o contrato continua sendo o que foi assinado.",
      "Com \"Cliente cuida do óleo\", o portal do cliente mostra o aviso \"Trocou o óleo? Registre aqui\" na tela inicial e o card \"Trocas de óleo\", com o histórico, no topo da locação: a cada troca ele registra o dia, o km do painel, a foto do hodômetro, a nota ou recibo e o comprovante de pagamento. Nada é obrigatório (desde 28/12/2026), mas sem o km o sistema não sabe quanto o veículo rodou entre as trocas. Cada troca vira uma manutenção preventiva de fluidos, feita pelo cliente e sem custo para a empresa, e mostra quantos km se passaram desde a anterior.",
      "Reembolso nessa regra (desde 28/12/2026): nasce desligado, e o portal não mostra o botão nem aceita pedido. Para liberar a despesa que a equipe autorizou (ex.: pastilha de freio que o cliente comprou), ligue \"Pode pedir reembolso\" na mesma janela da regra. O óleo continua por conta do cliente. Pedido feito antes de mudar a regra continua aparecendo para ele. No WhatsApp, o menu do Livrinho Assistente troca \"Pedir reembolso\" por \"Registrar troca de óleo\" para quem está sem reembolso.",
      "O pedido de manutenção continua no portal, com o tipo: Preventiva (a revisão por km está chegando) ou Corretiva (algo quebrou; pelo contrato, por conta do cliente).",
      "Histórico de cuidados (na locação, e pelo Livrinho em \"ver a locação\"): as trocas de óleo com o km entre elas, as revisões e os pedidos, do mais antigo ao mais novo. Intervalo acima de 1.000 km entre duas trocas fica destacado, e o card mostra o km rodado desde a última troca pelo último km que o sistema conhece (vistoria, pedido ou manutenção). Como o rastreador não está integrado, o km depende do que o cliente e a equipe registram. É esse histórico que pesa no fim de um contrato de fidelidade (mau cuidado pode impedir a transferência do veículo).",
      "Por enquanto é só destaque: o sistema não cobra nem avisa o cliente quando a troca atrasa.",
    ].join("\n"),
  },
  {
    id: "cobrar-do-cliente",
    area: "Cobrança e financeiro",
    title: "Cobrar do cliente uma manutenção ou despesa nossa",
    keywords: [
      "cobrar do cliente", "repassar custo", "repassar manutenção", "débito do cliente", "lançar débito",
      "cliente paga a manutenção", "avaria", "multa que pagamos", "ressarcir", "ligar manutenção à locação",
      "manutenção sem cliente", "trocar locação da manutenção",
    ],
    text: [
      "Na manutenção: \"Editar\" agora tem o campo \"Locação / cliente\" — escolha uma locação do mesmo veículo (ou \"Nenhuma\", se o custo é só da empresa).",
      "Para o cliente pagar: na tela da manutenção, \"Cobrar do cliente\". Vem preenchido com o cliente da locação, o valor e o dia da manutenção; ajuste se for cobrar só uma parte. Vira um débito do cliente ligado à manutenção, e a tela passa a mostrar \"Cobrada de Fulano\".",
      "Despesa nossa (ex.: multa que a empresa pagou): em Financeiro › Contas do mês, na linha já lançada, o ícone de mão com moedas (\"Cobrar de um cliente\") faz o mesmo — escolha o cliente.",
      "Depois é um débito como os outros: abate pela parte da diária para débitos, por pagamento à vista ou pelo link de \"Cobrar saldo devedor\" na ficha do cliente.",
      "Pelo assistente (chat ou WhatsApp): \"cobra do Fulano a manutenção da TUJ-4I72\" — ele usa a manutenção como origem e mostra a prévia antes. Também liga uma manutenção a uma locação (\"essa manutenção é da LOC-…\").",
    ].join("\n"),
  },
  {
    id: "baixa-custo-fixo",
    area: "Cobrança e financeiro",
    title: "Dar baixa num custo fixo (contador, rastreador, seguro) com o comprovante",
    keywords: ["baixa", "dar baixa", "pagar conta", "custo fixo", "contador", "comprovante", "boleto pago", "conta do mês paga"],
    text: [
      "Na tela: Financeiro › Contas do mês › \"Registrar\" na linha do custo, com situação Paga, o dia e o comprovante anexado.",
      "Pelo assistente (chat ou WhatsApp): mande o comprovante e diga \"paguei o contador de novembro\". Ele acha o custo, usa o valor do comprovante (ou o mensal), mostra a prévia e só grava depois do seu \"sim\", com o comprovante guardado na conta. Se o mês já está pago, ele avisa.",
      "Liberar em Configurações › Integrações › Permissões: \"Dar baixa em custo fixo do mês\".",
    ].join("\n"),
  },
  {
    id: "lacunas",
    area: "Configurações",
    title: "Lacunas: o que o assistente não soube responder",
    keywords: [
      "lacunas", "lacuna", "o que a ia não soube", "perguntas sem resposta", "resolver lacuna",
      "marcar como resolvida", "reabrir lacuna", "ferramenta que falta", "quem ficou sem permissão",
    ],
    text: [
      "Só para administrador: Auditoria › Lacunas lista o que perguntaram ao assistente (tela, WhatsApp ou MCP) e ele não soube responder, com o motivo, quem perguntou e quando, e as ferramentas recusadas por falta de permissão.",
      "A lista mostra as perguntas em aberto. Quando a lacuna foi atendida (a ferramenta foi criada, a permissão liberada ou decidiu-se não fazer), clique em \"Resolver\" e, se quiser, escreva como (ex.: \"feito na 1.64.0\"). Ela sai da lista, mas continua no filtro \"Resolvidas\", com quem resolveu e quando; \"Reabrir\" a devolve.",
      "Pelo assistente (privado, tela ou MCP — nunca no grupo): \"quais lacunas estão abertas?\" e \"marca como resolvida a do custo fixo\"; ele mostra a prévia e pede o seu \"sim\". Liberar em Configurações › Integrações › Permissões: \"Resolver lacuna\".",
    ].join("\n"),
  },
  {
    id: "notas",
    area: "Locação e contrato",
    title: "Notas da equipe na locação e no cliente (texto, arquivos e áudio)",
    keywords: [
      "nota", "notas", "anotação", "anotar", "observação", "lembrete", "combinado com o cliente", "ocorrência",
      "registrar conversa", "anexar print", "nota com arquivo", "nota na locação", "nota no cliente",
      "áudio", "audio do whatsapp", "anexar áudio", "ouvir áudio",
    ],
    text: [
      "Na locação ou na ficha do cliente, card \"Notas\" › \"Nova nota\".",
      "A nota tem título (opcional), o texto e, se quiser, arquivos: clique em \"Anexar arquivos\", arraste ou cole um print com Ctrl+V. Precisa de pelo menos um dos três.",
      "O texto aceita Markdown (# título, **negrito**, - lista, > citação) e pode ser longo (até 100 mil caracteres: cabe a transcrição inteira de uma ligação). O card mostra o começo; clique na nota para abrir a tela dela, com o texto formatado, os arquivos e o player do áudio.",
      "Na ficha do cliente aparecem as notas dele e as de cada locação dele, com a origem marcada (ex.: Locação LOC-…).",
      "Áudio também vale (inclusive o .ogg do WhatsApp, em qualquer anexo do sistema): ao salvar, ele vira MP3 e toca direto na tela, no botão de play, em qualquer celular ou computador.",
      "Só a equipe vê as notas; o cliente não vê nada delas no portal.",
      "Cada nota mostra quem escreveu e quando. Quem escreveu (ou um administrador) edita o título e o texto, anexa mais arquivos ou exclui a nota; excluir apaga os arquivos dela também.",
      "Os arquivos das notas também aparecem em Configurações › Documentos, na pasta \"Notas\".",
      "O assistente lê as notas (\"o que anotaram sobre o Fulano?\") e escreve uma nota quando você pede (\"anota na LOC-… que ele vai atrasar\"), com prévia e confirmação; dá para mandar o print ou o PDF junto no chat. Pelo MCP (Claude Code, Codex) também vai áudio: o link_para_enviar_arquivo aceita o .ogg do WhatsApp.",
    ].join("\n"),
  },
  {
    id: "analise-de-manutencao",
    area: "Locação e contrato",
    title: "Taxa de manutenção: análise por veículo, modelo, cliente, mês…",
    keywords: [
      "taxa de manutenção", "nossa taxa de manutenção", "análise de manutenção", "analise de manutencao", "custo de manutenção",
      "quanto gasta de manutenção", "qual veículo gasta mais", "qual moto gasta mais", "qual modelo gasta mais", "cliente que quebra o veículo", "custo por km",
      "r$ por km", "custo por veículo", "manutenção por mês", "% da receita", "percentual da receita", "gasto por oficina",
      "preventiva ou corretiva", "manutenção por serviço", "quem pagou a manutenção",
    ],
    text: [
      "Frota › Taxa de manutenção (ou o botão \"Análise\" em Frota › Manutenções; o painel mostra o resumo dos últimos 12 meses no card \"Taxa de manutenção\").",
      "Escolha o período e \"Agrupar por\": veículo, modelo, ano, dono (empresa ou parceiro), cliente, locação, mês, tempo de locação, tipo, serviço, oficina ou quem pagou.",
      "Cada linha mostra as quatro réguas, calculadas no servidor: custo total, R$ por veículo-mês (o custo dividido pelos meses que os veículos daquela linha ficaram na frota, somados: 3 veículos por 6 meses = 18 meses), R$ por km e % da receita (o custo sobre o aluguel recebido das locações, sem caução). \"Ordenar por\" escolhe a régua do gráfico e da ordem da tabela.",
      "Manutenção sem locação ligada é encaixada na locação que estava rodando no veículo naquele dia; dias sem locação aparecem como \"Sem locação (veículo parado)\".",
      "O R$ por km só conta onde há leitura de odômetro (km da vistoria ou da manutenção): o km entre duas leituras é espalhado pelos dias entre elas. A tela diz quantos veículos têm km medido; quanto mais vistorias com km, mais confiável.",
      "Em tipo, serviço, oficina e quem pagou o denominador é a frota inteira (essas linhas não repartem a frota). No serviço, uma manutenção com vários serviços tem o custo dividido igualmente entre eles.",
      "Clicar numa linha abre as manutenções por trás dela, cada uma com link para o detalhe.",
      "O assistente responde as mesmas contas (\"qual a nossa taxa de manutenção por modelo?\") e manda o link da tela.",
    ].join("\n"),
  },
  {
    id: "crm",
    area: "Comercial",
    title: "CRM: leads, funil e links de campanha",
    keywords: ["lead", "crm", "funil", "campanha", "link de campanha", "utm", "captação", "interessado"],
    text: [
      "Comercial › CRM: leads por estágio, atividades (ligação, WhatsApp…), perda com motivo e retomada.",
      "Links rastreáveis por canal: Comercial › CRM › Links (gera um link curto /l/… para publicar).",
      "Lead que fechou: \"Converter em cliente\" no lead.",
    ].join("\n"),
  },
  {
    id: "qualidade-do-lead",
    area: "Comercial",
    title: "Qualidade do lead: suspeitos, duplicados e ficha técnica",
    keywords: [
      "lead suspeito", "lead falso", "lead lixo", "spam", "lead inválido", "lead de teste", "descartar lead",
      "descartar como inválido", "lead duplicado", "leads repetidos", "ficha técnica", "de onde veio o lead",
      "ip do lead", "aparelho do lead", "nota do lead", "qualidade do lead", "robô",
    ],
    text: [
      "Comercial › CRM: cada lead ganha uma nota de 0 a 100 e um selo. \"Suspeito\" (vermelho) = quase certamente lixo; \"Atenção\" (âmbar) = vale olhar; sem selo = normal. Passe o mouse no selo para ver os motivos.",
      "O que pesa: nome sem sentido (\"kkkkk\", teclado), nome de teste, DDD que não existe, telefone inventado (00000-0000, 99999-9999), e-mail inventado ou descartável, respostas que se contradizem, mesmo telefone ou e-mail de outro lead, formulário preenchido rápido demais, nenhum toque na tela, acesso de servidor/VPN ou de fora do Brasil, e o mesmo aparelho usado por outro lead com outro telefone.",
      "A nota nunca bloqueia ninguém: ela só marca. Quem decide é a equipe.",
      "Para limpar: no filtro \"Qualidade\" escolha \"Suspeitos\" ou \"Com alerta\", marque os leads na tabela e use \"Descartar\" (Inválido ou Duplicado). Também dá para escolher o motivo \"Inválido\" ao marcar um lead como perdido.",
      "Lead descartado como Inválido ou Duplicado sai do funil e da conversão por origem; o painel do CRM mostra quantos foram descartados. Nada é apagado: o lead fica com a trilha dizendo quem descartou.",
      "Ficha técnica (no detalhe do lead): por onde entrou (site, pré-cadastro, equipe), a internet (país e provedor pelo IP; servidor/VPN aparece como tal), o navegador e o aparelho (fuso, tela, se é celular), como preencheu (tempo, o que foi digitado ou colado) e os leads ligados (mesmo aparelho, mesma internet, mesmo telefone ou e-mail).",
      "Nada disso pede permissão ao visitante (sem localização, câmera nem contatos). A coleta é para prevenção de fraude e qualidade do cadastro, e deve constar na política de privacidade.",
      "Leads antigos (antes de 07/12/2026) não têm ficha técnica: a nota deles usa só nome, telefone, e-mail e duplicados.",
    ].join("\n"),
  },
  {
    id: "bloquear-robo",
    area: "Comercial",
    title: "Robôs e ataques no formulário: proteção e bloqueio",
    keywords: [
      "bloquear lead", "bloquear ip", "bloquear robô", "ataque", "ataque no formulário", "robô no site",
      "desbloquear", "captcha", "recaptcha", "turnstile", "não sou robô", "vpn", "leads falsos em massa",
      "formulário público", "spam no site", "cliente suspeito", "quarentena", "arquivo malicioso",
      "confiar no cliente", "suspender portal", "bloquear portal", "acesso ao portal",
    ],
    text: [
      "Os formulários públicos (Quero alugar, questionário e pré-cadastro) têm quatro proteções: limite de envios por internet (3 a cada 10 minutos e 8 por dia), a verificação \"não sou robô\" da Cloudflare (quase sempre invisível), recusa de acesso por servidor ou VPN (a pessoa vê o aviso para desligar a VPN ou chamar no WhatsApp) e a lista de bloqueio da equipe.",
      "Para bloquear: abra o lead suspeito no CRM, vá à Ficha técnica e clique em \"Bloquear quem enviou\". Dá para incluir os leads ligados pelo mesmo aparelho ou pela mesma internet (nunca os ligados só por telefone ou e-mail, que podem ser de uma pessoa real).",
      "O bloqueio vale para a internet (IP, por 90 dias) e para o navegador. Quem está bloqueado vê a mensagem de sucesso de sempre, mas nada chega ao CRM, para o robô não perceber.",
      "Os leads bloqueados NÃO são apagados nem descartados: ficam como histórico. Descartar como Inválido continua sendo uma ação à parte.",
      "Para desbloquear: na mesma Ficha técnica, \"Desbloquear\". O bloqueio fica no histórico com quem desbloqueou.",
      "Quem volta pelo formulário com o mesmo nome e telefone continua o lead que já existe, mas a página mostra só o que a pessoa digitou naquela hora, nunca o nome completo ou o e-mail guardados no cadastro.",
      "Cliente suspeito: o cliente criado pelo questionário ou pré-cadastro de um lead suspeito (nota Suspeito, bloqueado no site ou descartado como Inválido), e ainda sem locação, ganha o selo \"Suspeito\". Os arquivos que ele enviou ficam em quarentena: somem das telas, do download, da busca e do Livrinho, porque podem ser maliciosos.",
      "Se o CPF digitado era de um cliente que já existia, esse cliente não vira suspeito, mas os arquivos enviados naquele formulário também ficam em quarentena.",
      "Para liberar (só o administrador): na ficha do cliente, \"Confiar neste cliente\". O selo sai, os arquivos voltam e o sistema não marca de novo.",
      "Portal do cliente: só entra quem tem locação. Quem só se cadastrou pelo site vê o aviso de que o portal abre quando a locação começar. Na ficha do cliente dá para \"Suspender acesso ao portal\" de alguém com locação; a sessão aberta cai na hora.",
      "A carteira pix do portal (e o cadastro de chave pelo WhatsApp) só funciona com locação em andamento: a consulta da chave mostra o nome do dono e não pode virar uma busca aberta.",
    ].join("\n"),
  },
  {
    id: "parceiros",
    area: "Parceiros",
    title: "Parceiros (investidores e proprietários)",
    keywords: [
      "parceiro", "investidor", "proprietário", "titular", "documento no nome da empresa", "cadastro do parceiro", "documentos do parceiro", "telefone do parceiro", "calculadora", "repasse",
      "repasse fixo", "repasse por moto", "taxa de manutenção", "parte do custo", "custo mais taxa", "conta da oficina", "dono paga a oficina", "administração", "sublocação", "gestão de bens",
      "locação oferecida", "valor semanal", "valor mensal", "reajuste", "incluir veículo no contrato",
      "copiar link", "compartilhar simulação", "link da simulação", "mandar simulação",
      "taxa de administração", "taxa sobre o repasse", "5% do repasse", "investimento com repasse fixo", "motos no cnpj", "moto paga pelo parceiro",
    ],
    text: [
      "Operação › Parceiros: cadastro do parceiro e contratos (investimento ou administração). \"Novo contrato\" abre a tela com a calculadora ao vivo de quanto o parceiro recebe.",
      "Veículos do contrato: ao incluir, informe o valor oferecido na locação semanal, na mensal ou nos dois (diária não entra). Os valores são de referência: o contrato diz que a empresa pode reajustá-los, qualquer que seja a recorrência, avisando o parceiro antes.",
      "Quem é quem na ficha do veículo: o proprietário é sempre o parceiro do contrato. No investimento o documento (titular) fica no nome da empresa; na administração pode ficar no nome do parceiro ou da empresa (desde 22/11/2026). O texto do contrato de administração diz em nome de quem está cada veículo e, se estiver no da empresa, que ela o transfere ao dono na rescisão.",
      "Administração tem duas formas de repasse: \"Taxa da empresa\" (a empresa fica com um % e/ou um valor fixo e o proprietário recebe o resto) ou \"Repasse fixo por veículo\" (o proprietário recebe ATÉ R$ X por veículo por mês — o teto —, proporcional aos dias em que ela ficou alugada, menos a parte dele na manutenção do mês e as despesas marcadas como dele, como o seguro, descontado inteiro mesmo com o veículo parado; o que o locatário paga acima disso fica com a empresa).",
      "No repasse fixo a empresa leva o veículo na oficina e paga a conta; em \"Conta da oficina no repasse\" você escolhe quanto disso sai do repasse do dono: \"Dono paga X% da oficina\" (só o percentual da conta; o resto a empresa assume) ou \"Dono paga a oficina + X%\" (a conta inteira mais o percentual de taxa). Na calculadora, ponha um valor em \"Oficina no mês (simulação)\" para ver as duas formas lado a lado: quanto sai do repasse, quanto o dono recebe e quanto fica para a empresa. IPVA e licenciamento com o proprietário são pagos direto por ele (não saem do repasse). Se os descontos passarem do repasse, ele recebe zero e a diferença fica para o repasse seguinte.",
      "Investimento também pode ter \"Repasse fixo por veículo\" (desde 22/11/2026): os veículos ficam no CNPJ da empresa, foram pagos pelo parceiro e voltam para ele no fim, e ele recebe até R$ X por veículo por mês, proporcional aos dias alugados e pagos — moto parada ou locatário inadimplente não gera repasse naqueles dias.",
      "No repasse fixo (investimento ou administração), \"Taxa da empresa sobre o repasse (%)\" é o quanto a empresa fica do valor fixo: R$ 1.000 com 5% = repasse de até R$ 950 por veículo. A calculadora mostra a taxa numa linha própria.",
      "Compartilhar uma simulação: em \"Editar\" (contrato em rascunho), o que você muda nos termos e na calculadora fica no endereço da página; \"Copiar link\" leva a mesma simulação para outra pessoa da equipe. Quem abre vê o aviso \"Simulação aberta por link\": nada foi salvo até alguém clicar em \"Salvar contrato\".",
      "Para montar o texto do contrato com o assistente, veja \"Montar o contrato do parceiro com o Livrinho\".",
      "Na tela do parceiro, a seção Documentos guarda os papéis dele (identidade, comprovante de residência, contrato social, cartão CNPJ). O telefone fica no cadastro (Editar).",
      "O parceiro acompanha tudo na área do parceiro (login próprio). O repasse é sempre feito por fora.",
    ].join("\n"),
  },
  {
    id: "contrato-de-parceiro",
    area: "Parceiros",
    title: "Montar o contrato do parceiro com o Livrinho (rascunho vivo)",
    keywords: [
      "contrato de parceiro", "contrato do parceiro", "montar contrato", "montar contrato do parceiro", "monto o contrato do parceiro", "fazer o contrato do parceiro", "rascunho do contrato do parceiro", "rascunho vivo",
      "texto do contrato do parceiro", "contrato do proprietário", "contrato do investidor", "revisão do parceiro",
      "enviar para revisão", "proposta para o parceiro", "contrato do parceiro para assinatura",
      "anexar contrato antigo", "livrinho contrato parceiro", "combinado do whatsapp",
      "outro termo", "incluir termo", "aditivo", "termo livre", "termo de aporte", "termo de reconhecimento de aporte", "transferência das motos", "transferência dos bens", "dois contratos", "documentos do contrato", "aporte em motos", "livrinho vê os termos", "contrato e termos juntos",
    ],
    text: [
      "Comece pelo chat do assistente: cole a conversa com o combinado (ex.: a mensagem do WhatsApp) e peça para montar o contrato do parceiro. Ele propõe o contrato com os termos e a calculadora; confirme uma vez (ou use \"Preencher na tela\" para conferir campo a campo).",
      "A tela do contrato tem duas abas, com o Livrinho fixo ao lado nas duas (a mesma conversa): \"Termos\" (o formulário e a calculadora \"Quanto o parceiro recebe?\") e \"Contrato\" (o texto). No \"Novo contrato\", a aba Contrato mostra a prévia do texto gerada dos termos; ao salvar (ou quando o Livrinho cria o contrato), a tela abre o contrato e a conversa vai junto.",
      "Daí em diante é um RASCUNHO VIVO: Operação › Parceiros › o contrato › \"Montar contrato\". Peça os ajustes conversando (\"põe a reavaliação a cada 3 meses\", \"o seguro é R$ 140\", \"inclui o veículo ABC1D23\") e o assistente muda o texto, os termos, os veículos e a calculadora na hora, sem pedir confirmação a cada mudança. Tudo fica salvo e dá para \"Desfazer\". Se outra pessoa mexer, a tela atualiza sozinha. A conversa fica guardada no navegador: atualizar a página (F5) não perde nada; o lápis no topo do chat começa uma conversa nova.",
      "Anexos: mande no chat fotos, PDFs ou arquivos do Word (.docx) — um contrato antigo, um acordo assinado, o print da conversa, o CRLV — que ele usa como fonte para os termos e as cláusulas, e diz o que veio de qual anexo. Se o anexo contradiz o rascunho, ele pergunta qual vale. Até 5 arquivos por mensagem (imagem até 5 MB, PDF e Word até 15 MB).",
      "O rascunho só sai quando alguém clica: \"Enviar para revisão do parceiro\" (vira proposta; ele aceita ou recusa na área dele) ou \"Enviar para assinatura\" (quando o combinado já foi fechado por fora: fica registrado como aceito pela locadora e o pedido de assinatura abre com o parceiro). Proposta já enviada que o parceiro não aceitou na área dele (o combinado foi fechado por fora): no card \"Proposta ao parceiro\" a versão \"Enviada\" tem \"Enviar para assinatura\", que registra o aceite pela locadora e abre o pedido com o contrato e os outros documentos (ex.: termo de aporte) no MESMO envelope da Clicksign. Depois de enviado, texto e termos travam. Antes de enviar, inclua os veículos.",
      "Documentos do contrato: no investimento ou na administração (desde 01/12/2026, para os veículos do parceiro registrados no nome da empresa), \"Incluir termo de aporte\" acrescenta o Termo de reconhecimento de aporte e transferência dos bens (o parceiro pagou os veículos que estão no nome da empresa e, no fim, recebe os próprios veículos — não o dinheiro de volta). Ele ganha uma aba própria ao lado de \"Contrato\", com texto vivo, Livrinho, histórico e \"Desfazer\" iguais aos do contrato, e o contrato passa a citá-lo na cláusula de rescisão.",
      "\"Incluir termo\" também oferece \"Outro termo\": você dá o nome (ex.: \"Aditivo de reajuste\", \"Termo de entrega do veículo\") e ele começa com as partes e o código do contrato, para você (ou o Livrinho) escrever o resto. Vale para investimento e administração e pode haver vários; o termo de aporte é um só. Cada termo tem a sua aba no editor.",
      "O Livrinho enxerga o contrato e todos os termos ao mesmo tempo, qualquer que seja a aba aberta: pergunte \"o termo de aporte bate com o contrato?\" ou peça \"tira a taxa de 5% em todos os documentos\" e ele lê e ajusta cada um, dizendo em quais mexeu. A aba de cada documento atualiza sozinha.",
      "A proposta leva os dois: o parceiro vê os dois PDFs na área dele e aceita ou recusa o conjunto. Na assinatura vai UM envelope com os dois documentos — um convite só, e ele assina os dois no mesmo fluxo. Ao fechar, os dois ficam marcados como assinados.",
      "Criar o contrato pelo assistente precisa da ferramenta liberada em Configurações › Integrações › Permissões (\"preparar contrato de parceiro\"); os ajustes do rascunho já vêm liberados.",
    ].join("\n"),
  },
  {
    id: "repasse-do-parceiro",
    area: "Parceiros",
    title: "Calcular o repasse do parceiro (extrato do mês)",
    keywords: [
      "calcular repasse", "quanto o parceiro recebe no mês", "repasse do mês", "extrato do contrato", "demonstrativo do repasse",
      "dias pagos do parceiro", "repasse de novembro", "fechar o repasse", "quanto pagar ao parceiro", "resumo do repasse", "copiar resumo",
      "saldo para o próximo mês", "dia pago em atraso", "mês civil", "valor do dia", "dia parado", "pago depois do repasse", "entra no repasse seguinte",
    ],
    text: [
      "Operação › Parceiros › o contrato › \"Extrato\" (em qualquer situação: no rascunho é uma simulação com os dados reais). Escolha o mês. Para registrar o repasse pago e ver os meses em aberto, veja \"Extrato do parceiro\".",
      "O cálculo é do servidor, com as regras do contrato, sobre o que de fato aconteceu: os veículos do contrato, as locações de cada um e os dias pagos (o mesmo extrato de dias do aluguel do cliente).",
      "Repasse fixo (como manda o contrato): cada dia alugado vale o valor fixo ÷ os dias do mês (mês inteiro alugado e pago = valor cheio). O dia entra no repasse do mês dele quando o aluguel chegou até o dia do repasse (para dezembro, até 05/01). Se o locatário pagou depois, o dia entra no repasse seguinte ao pagamento — nunca se perde. Dia parado ou não pago não rende; o aluguel de um locatário nunca paga os dias que outro deve. Desconto dado pela empresa conta como pago; saldo passado para débito do cliente, não. Sai a taxa da empresa e, se o contrato disser, a parte do parceiro na manutenção que a empresa pagou no mês. Repasse por percentual: vale o aluguel RECEBIDO no mês (sem caução, sem multa e juros, sem desconto).",
      "Despesas do parceiro que a empresa pagou (IPVA atrasado, multa dele) saem do repasse do período em que foram pagas — veja \"Despesas do parceiro\".",
      "Se os descontos passarem do repasse, o mês fica em zero e a diferença aparece como \"fica para o próximo mês\" — o mês seguinte já começa descontando.",
      "Cada veículo abre com as locações (cliente, dias pagos, em aberto, ainda não vencidos, aluguel recebido) e, embaixo de cada uma, os períodos — de que dia a que dia (ex.: \"Pagos: 14/11 a 27/11 (14 dias)\", \"Ainda não vencidos: 28/11 a 30/11\") —, e as manutenções do mês (com quem pagou). \"Copiar resumo\" copia o texto pronto para mandar ao parceiro, com os períodos.",
      "Seguro e rastreador marcados como do parceiro não entram no cálculo (aparece o aviso): desconte à mão. O sistema não paga o repasse: isso é sempre por fora.",
      "No Livrinho: \"calcula o repasse do Italo de novembro\" (ferramenta \"calcular repasse\", liberada em Configurações › Integrações › Permissões).",
    ].join("\n"),
  },
  {
    id: "conta-do-parceiro",
    area: "Parceiros",
    title: "Extrato do parceiro: repasses em aberto, repasse pago e mês fechado",
    keywords: [
      "extrato do parceiro", "conta do parceiro", "conta corrente do parceiro", "repasse em aberto", "repasse pago", "registrar repasse",
      "registrar repasse pago", "comprovante do repasse", "quanto devemos ao parceiro", "saldo do parceiro", "demonstrativo do parceiro",
      "pdf do repasse", "previsto do parceiro", "previsão do repasse", "fechar o mês do parceiro", "ajuste de mês", "ver como o parceiro", "personificar parceiro", "área do parceiro",
    ],
    text: [
      "Operação › Parceiros › o contrato › \"Extrato\": todos os meses desde o início do contrato, cada um com a situação — Repasse em aberto, Pago em parte, Pago, Sem repasse ou Mês em andamento —, o valor, o que já foi pago, o que falta e o vencimento (o dia do repasse no mês seguinte; passou dele, fica \"Venceu\").",
      "Clique no mês para o extrato completo, no formato de demonstrativo: por veículo, os dias locados e pagos × o valor por dia, os dias pagos depois, os previstos, os em atraso, a taxa e a manutenção descontada; no fim, o total a repassar, o que foi pago e o saldo. \"PDF\" baixa o mesmo extrato para mandar ao parceiro.",
      "\"Registrar repasse pago\": informe o mês de referência, o valor e o dia em que você pagou (o sistema nunca paga nada, só registra) e anexe o comprovante. O valor abate os meses em aberto do mais antigo para o mais novo; o que passar vira crédito.",
      "Avisar o parceiro no WhatsApp: com \"Avisar no WhatsApp\" ligado, depois de salvar e subir o comprovante o parceiro recebe no privado o valor, o dia, o extrato do mês em PDF (a versão do parceiro) e o comprovante. Cada repasse da lista mostra quando foi avisado e tem \"Avisar no WhatsApp\" para enviar depois ou de novo. O parceiro precisa ter celular no cadastro.",
      "Ao registrar o pagamento, os meses terminados até o de referência FECHAM: o extrato deles fica como foi pago e não muda mais. Se depois algo mudar num mês fechado (uma baixa corrigida, um pix lançado atrasado), a diferença entra como \"Ajuste de <mês>\" no próximo mês em aberto.",
      "Extrato por cobrança: em cada veículo, as cobranças do locatário que contam para este repasse, uma por linha, como no Asaas: período, vencimento, valor do aluguel (sem multa e juros), situação (Paga em dd/mm, A vencer, Em atraso, Paga em parte) e quanto entrou por ela. A que vence até o dia do repasse e ainda não foi paga aparece em itálico, como previsto, e não entra no total até o locatário pagar. Vencer hoje não é atraso: só no dia seguinte sem pagamento ela vira \"Em atraso\". Paga antes de vencer já conta: sai como \"Paga em dd/mm\" e entra no total e no \"Falta separar\" no dia do pagamento. Embaixo, a conta do veículo: \os dias pagos × o valor do dia (uma cobrança que pega dois meses diz \"15 dias de novembro + 15 de dezembro\"), a cobrança paga depois do dia do repasse (\"entra em <mês>\"), as em atraso (\"entra quando pagar\"), a taxa, a manutenção e as despesas do parceiro. No topo, uma frase resume o mês (no mês em andamento: quanto já foi recebido e quanto fica o repasse se todos pagarem em dia).",
      "Repasse registrado por engano: exclua (os meses que ele fechou reabrem). Só dá para excluir o último; se um mês depois já foi fechado por outro pagamento, exclua esse antes.",
      "O parceiro vê o mesmo extrato na área dele (aluguel do cliente sem multa e juros; todas as manutenções dos veículos dele, sem nada sobre reembolso) e baixa o PDF e os comprovantes.",
      "\"Ver como o parceiro\" (só administrador, na ficha do parceiro): abre a área do parceiro exatamente como ele vê, só para olhar — nada pode ser alterado dali — e mostra também os contratos ainda em rascunho, para conferir antes de ele assinar. Vale por 2 horas.",
      "No Livrinho: \"quanto devemos ao Italo?\" (ferramenta \"conta do parceiro\") e \"registra o repasse de novembro do Italo, R$ 466,67 pago hoje\" (\"registrar repasse pago\", com confirmação). As duas são liberadas em Configurações › Integrações › Permissões.",
    ].join("\n"),
  },
  {
    id: "despesas-do-parceiro",
    area: "Parceiros",
    title: "Despesas do parceiro pagas pela empresa (IPVA, multa)",
    keywords: [
      "despesa do parceiro", "despesas do contrato", "lançar despesa no contrato", "ipva do parceiro", "ipva atrasado", "multa do parceiro",
      "descontar do repasse", "desconto no repasse", "comprovante da despesa", "despesa paga pela empresa",
    ],
    text: [
      "Operação › Parceiros › o contrato › \"Extrato\" › \"Despesas do parceiro\" › \"Lançar despesa\": para a conta que é do parceiro e a empresa pagou por ele (ex.: IPVA atrasado).",
      "Informe o veículo do contrato, a locação (opcional — só aparecem as daquele veículo), a descrição, o valor e o dia em que a empresa pagou, e anexe o comprovante. O sistema não paga nada: só registra.",
      "A despesa sai do repasse do período em que foi paga: IPVA pago em 20/01 sai do repasse de janeiro (pago em 05/02); pago em 03/01, ainda sai do de dezembro (repasse em 05/01). Se passar do repasse, o resto fica para o mês seguinte.",
      "Aparece no extrato do parceiro como desconto, com o dia do pagamento, e ele vê o comprovante. Lançou errado: edite ou exclua (se o mês já foi fechado, a diferença entra como ajuste no próximo mês em aberto).",
      "Manutenção não é aqui: essa entra pela manutenção do veículo, com a regra do contrato.",
      "No Livrinho: \"lança o IPVA do Italo, R$ 300, placa ABC1D23, pago hoje\" (\"lançar despesa do parceiro\", com confirmação) e \"que despesas do Italo a gente pagou?\". Liberadas em Configurações › Integrações › Permissões.",
    ].join("\n"),
  },
  {
    id: "caixinha-do-parceiro",
    area: "Parceiros",
    title: "Caixinha do parceiro: separar o dinheiro dele para não misturar",
    keywords: [
      "caixinha", "caixinha do parceiro", "separar dinheiro", "separar o dinheiro do parceiro", "separar repasse", "guardar repasse",
      "falta separar", "dinheiro do parceiro", "não misturar", "reservar repasse", "conta separada",
    ],
    text: [
      "Operação › Parceiros › o contrato › \"Extrato\" › card \"Caixinha do parceiro\" (só a gestão vê; o parceiro não). Serve para tirar do caixa geral o dinheiro que é do parceiro, numa conta ou caixinha à parte.",
      "\"Falta separar\" é o que os locatários já pagaram e é do parceiro (todos os meses, inclusive o que está em andamento), menos os repasses já pagos e o que já está na caixinha.",
      "Toque em \"Separar\": o valor já vem com o que falta; informe o dia e, se quiser, uma observação. O sistema não move dinheiro: você transfere por fora e registra aqui.",
      "Quando outro locatário pagar, o \"Falta separar\" mostra só a diferença do que entrou depois da última separação.",
      "Ao registrar o repasse pago, ele sai primeiro da caixinha; o que faltar saiu do caixa geral (Asaas/Inter). O histórico mostra quanto veio de cada lado e quanto ficou guardado.",
      "\"Separado a mais\" aparece quando a caixinha passa do que é do parceiro (ex.: um pagamento estornado depois). Separação lançada errada: exclua no histórico.",
    ].join("\n"),
  },
  {
    id: "financeiro",
    area: "Cobrança e financeiro",
    title: "Financeiro",
    keywords: ["financeiro", "saldo", "caixa", "contas do mês", "custos fixos", "dívidas", "débitos", "projeção", "inadimplência"],
    text: [
      "Financeiro › Visão geral (saldo, inadimplência, a receber), Contas do mês, Débitos (o que a empresa deve), Extrato (com exportação em Excel), Custos fixos e Projeções (com o relatório em PDF).",
    ].join("\n"),
  },
  {
    id: "cobrar-saldo-devedor",
    area: "Cobrança e financeiro",
    title: "Cobrar o saldo devedor (link de pagamento PIX ou cartão)",
    keywords: ["cobrar o saldo devedor", "saldo devedor", "link de pagamento", "juros do cartão", "taxa do cartão", "aceitar cartão", "pagar no cartão", "link da cobrança", "agrupar cobranças", "juntar cobranças", "pagar no cartão", "parcelar a dívida", "antecipação", "antecipar cartão", "cliente devendo", "locação encerrada com dívida", "checkout"],
    text: [
      "Na locação, \"Cobrar o saldo devedor\": mostra o saldo do sistema (o mesmo do extrato) e as cobranças de aluguel em aberto que serão agrupadas. Confirme e o sistema gera um link de pagamento que vale 7 dias.",
      "As cobranças agrupadas são removidas no Asaas (dá para restaurar lá, e os avisos de WhatsApp delas param) e ficam listadas no link, para o histórico. O saldo não muda: ele é contado pelos dias.",
      "Se o Asaas não deixar remover uma cobrança agrupada, ela continua cobrando sozinha: o link sai SEM o valor dela e a equipe recebe um aviso. Se sem ela não sobrar valor para o link, nada é gerado (aviso também) — remova a cobrança no Asaas e gere de novo.",
      "Se a página do link não conseguir carregar o PIX (Asaas fora do ar), ela avisa o cliente para atualizar em instantes, em vez de ficar sem o QR.",
      "Mande o link ao cliente (o botão já monta a mensagem do WhatsApp). Ele abre sem login e paga por PIX (copia e cola). Cartão só se você marcar \"Aceita cartão\" ao gerar: aí ele também pode pagar no cartão, com os juros do parcelamento por conta dele (as taxas ficam em Configurações › Juros do cartão; o padrão é 2 a 6×: 3,49%; 7 a 12×: 3,99%; mais R$ 0,49 por parcela; à vista sem acréscimo).",
      "Antecipação (Configurações › Juros do cartão): se vocês antecipam o cartão no Asaas, informe a taxa ao mês do à vista e a do parcelado. Ela entra nos juros do cliente (em média (parcelas + 1) ÷ 2 meses; 1 mês no à vista). Em 0%, nada é embutido.",
      "Em Configurações › Juros do cartão, o quadro \"Taxas da conta no Asaas\" mostra as taxas reais da conta (e até quando vale uma promoção); \"Usar as taxas do Asaas\" copia faixas e antecipação para a tabela (depois, Salvar). O exemplo tem um valor editável e a coluna \"Você recebe\" (o total menos a taxa real do Asaas; em vermelho, vocês absorvem parte dela) e acompanha o que é digitado, antes de salvar.",
      "O valor do link é o saldo MAIS a multa e os juros já corridos nas cobranças vencidas que ele agrupa (gerar o link não perdoa o atraso; a diária não tem multa). A prévia lista as cobranças, o que está no saldo sem cobrança (ex.: os últimos dias de uma locação mensal encerrada) e o que já foi pago em parte, fechando no valor.",
      "Pago, o saldo abate sozinho e o link fica \"Pago\" na locação. No cartão, o que abate é o saldo; os juros do cartão não viram adiantamento.",
      "Venceu sem pagar? \"Renovar\" dá mais 7 dias com o mesmo link. \"Cancelar\" desfaz o link (o saldo continua devido). Uma locação tem um link aberto por vez.",
      "Toda cobrança do Asaas também tem o seu link: na linha da cobrança, Opções › \"Link de pagamento\" (copiar ou WhatsApp). Ele não vence: vale enquanto a cobrança estiver em aberto. Em Opções › \"Aceitar cartão\" você liga o cartão naquela cobrança (vem desligado), venha ela de onde vier (avulsa, caução, cobrança automática).",
      "Pago no cartão, a cobrança fica paga no cartão aqui (pelo valor dela; os juros são do cliente) e, no Asaas, recebe baixa como \"recebida\" (como a baixa manual), para não continuar cobrando — ela não é apagada. Se essa baixa no Asaas falhar, a equipe recebe um aviso para dar a baixa lá.",
      "O cartão trava enquanto está sendo cobrado: um segundo clique em \"Pagar\" espera. Se a operadora não responder, o cliente vê que não deve tentar de novo e a equipe recebe um aviso para conferir no Asaas se a cobrança passou.",
      "Pelo Livrinho: \"cobra o saldo do Daniel\" — ele mostra a prévia e gera o link depois do seu \"sim\".",
    ].join("\n"),
  },
  {
    id: "extrato-bancario",
    area: "Cobrança e financeiro",
    title: "Extrato bancário (Asaas e Inter) e transferência interna",
    keywords: ["extrato bancário", "extrato do inter", "extrato do asaas", "transferência interna", "transferência entre contas", "exportar extrato", "planilha do contador", "pagador", "recebedor"],
    text: [
      "Financeiro › Extrato: os lançamentos do Asaas e do Inter como o banco mostra, com exportação em Excel para o contador (cada planilha tem a coluna Saldo, igual ao extrato oficial).",
      "Na coluna Pagador/Recebedor aparece o outro lado: quem pagou numa entrada, quem recebeu numa saída.",
      "Transferência interna é dinheiro passando de uma conta nossa para outra (ex.: Asaas → Inter). Ela continua no extrato, mas sai das entradas e saídas, porque não é faturamento nem gasto.",
      "O sistema marca sozinho quando o banco informa que quem pagou E quem recebeu têm o CNPJ da empresa. Quando só o nome parece ser o nosso, ele apenas sugere, e alguém marca na linha. Dá para desmarcar, e essa decisão fica gravada.",
      "No Asaas o extrato não traz CNPJ: o saque para a nossa conta é marcado quando o Inter mostra a entrada do mesmo valor, no mesmo dia (ou no seguinte), vinda do nosso CNPJ. Se a entrada do Inter for desmarcada, o saque do Asaas também deixa de contar como interno.",
      "A marcação automática fica gravada na primeira vez que o sistema a faz: o total do período não muda depois só porque o Inter ficou fora do ar num dia. Desmarcar continua valendo.",
      "Quando algo vem incompleto (o extrato completo do Inter não respondeu e veio o simples, sem pagador; o Inter não confirmou os saques do Asaas; o saldo não veio), a tela mostra um aviso na aba daquela conta e a planilha exportada leva o mesmo aviso no fechamento — os totais podem não estar completos.",
    ].join("\n"),
  },
  {
    id: "extrato-pelo-livrinho",
    area: "Cobrança e financeiro",
    title: "Extrato pelo Livrinho (e pelo MCP): planilha e descrições",
    keywords: ["me manda o extrato", "extrato de outubro", "extrato dos últimos 30 dias", "planilha do extrato pelo livrinho", "descrever lançamentos", "descrever o extrato", "descrição das transações", "reembolso referente à manutenção"],
    text: [
      "Peça ao Livrinho (ou ao Claude pelo MCP) \"me manda o extrato de outubro\", \"extrato de 05/10 a 20/10\" ou \"extrato dos últimos 30 dias\": ele gera as mesmas planilhas da tela, com TODOS os lançamentos do período, e manda o link para baixar.",
      "A exportação fica no histórico de Financeiro › Extrato como feita por \"<seu nome> através do Agente de IA\".",
      "Para descrever os lançamentos, peça \"descreve o extrato de outubro\": ele cruza cada lançamento com o que o sistema já tem (manutenção, reembolso, conta do mês, parcela de dívida, cobrança e pix de aluguel com o mesmo valor perto da data) e com as descrições que já escrevemos antes, e propõe textos como \"Reembolso referente à manutenção de 12/10 da CG 160\".",
      "Ele só grava depois que você confirma a prévia (antes → depois de cada linha). A descrição do banco nunca muda; a nossa aparece na tela e na planilha do contador.",
      "As ferramentas de extrato vêm desligadas: o admin libera em Configurações › Integrações › Permissões (\"Exportar extrato\", \"Extrato completo\", \"Contexto para descrever o extrato\" e \"Descrever lançamentos do extrato\").",
    ].join("\n"),
  },
  {
    id: "empresa",
    area: "Configurações",
    title: "Dados e documentos da empresa",
    keywords: ["empresa", "cnpj", "chave pix", "pix da empresa", "cartão cnpj", "contrato social", "endereço da empresa", "telefone da empresa", "e-mail da empresa"],
    text: [
      "Configurações › Empresa: dados cadastrais, contato e chave PIX (Editar) e, no fim da página, os documentos (contrato social, cartão CNPJ…). Integrações (Asaas, Clicksign, IA) também ficam ali.",
    ].join("\n"),
  },
  {
    id: "avisos-do-asaas",
    area: "Configurações",
    title: "Avisos do Asaas: modelos de notificação por tipo de locação",
    keywords: [
      "notificações do asaas", "avisos do asaas", "modelo de notificação", "whatsapp do asaas", "sms do asaas",
      "lembrete de cobrança", "aviso de vencimento", "relembrar cobrança", "aplicar modelo", "cliente não recebe aviso",
      "desligar notificações", "parar de avisar o cliente", "desligar avisos",
    ],
    text: [
      "O Asaas guarda as notificações no cliente, mas aqui elas seguem o tipo da locação: Configurações › Avisos do Asaas tem um modelo Semanal, um Mensal e um Diária (no mesmo formato da tela do Asaas: antes do vencimento, vencidas e pagas; \"Para mim\" e \"Para o cliente\").",
      "O cliente recebe o modelo da locação dele sozinho: ao criar ou ativar a locação, quando a periodicidade muda e ao vincular ao Asaas. Diária vem com tudo desligado (o pix é direto no banco).",
      "Na ficha do cliente, card \"Notificações do Asaas\": mostra o que está no Asaas agora, \"Aplicar modelo\" refaz pelo modelo e dá para ajustar à mão e \"Salvar no Asaas\" (vale até o próximo momento automático).",
      "\"Desligar todas as notificações\" (no mesmo card) para de vez os avisos do Asaas para aquele cliente (e-mail, SMS, WhatsApp), por exemplo numa locação encerrada em negociação. Os avisos ajustados ficam guardados e voltam com \"Religar\"; aplicar um modelo não religa.",
      "Só o administrador muda os modelos. Mudar um modelo não reescreve quem já está configurado: vale no próximo momento automático ou pelo \"Aplicar modelo\".",
    ].join("\n"),
  },
  {
    id: "usuarios-ia",
    area: "Configurações",
    title: "Usuários, permissões da IA e uso da IA",
    keywords: ["usuário", "senha", "permissão", "telefone do usuário", "outros telefones", "telefone extra", "celular da empresa", "segundo telefone", "liberar número no whatsapp", "documentos do usuário", "anexar documento do usuário", "permissões da ia", "liberar ferramenta", "uso da ia", "custo da ia", "agente"],
    text: [
      "Configurações › Usuários: equipe (admin × agente), com telefone opcional. \"Outros telefones\" (só o administrador preenche) são números da mesma pessoa, como o celular da empresa que ela usa: por eles o Livrinho no WhatsApp atende como se fosse ela, com o nome e as permissões dela. Um telefone só pode estar no cadastro de uma pessoa. A empresa nunca fica sem administrador: o único administrador não pode ser excluído nem deixar de ser administrador (promova outra pessoa antes).",
      "Na tela do usuário, a seção Documentos guarda os papéis dele (identidade, comprovante de residência, contrato de trabalho): clique, arraste ou cole o arquivo.",
      "Permissões da IA (o que cada um pode pedir ao assistente): Configurações › Integrações › Permissões.",
      "Quanto a IA custou: Configurações › Empresa › Uso da IA.",
    ].join("\n"),
  },
  {
    id: "livrinho-no-whatsapp",
    area: "Configurações",
    title: "Livrinho no grupo do WhatsApp (app de serviço)",
    keywords: [
      "whatsapp", "bot", "bot do whatsapp", "livrinho no whatsapp", "grupo dos sócios", "app de serviço",
      "token do bot", "bot não responde", "qr code do whatsapp", "trocar número do bot", "número banido",
      "confirmar pelo whatsapp", "aprovar ação no whatsapp", "código de confirmação", "pode montar não gravou", "conversa com o bot",
      "continuar a conversa", "bot entende o contexto", "o que ele disse no áudio", "transcrição do áudio",
      "resumir o grupo", "não ouvi o áudio", "foto no whatsapp", "comprovante no grupo", "registra essa manutenção",
    ],
    text: [
      "O Livrinho também responde num grupo do WhatsApp: é o mesmo assistente do sistema, com outra porta de entrada. No grupo, chame começando a mensagem com um dos gatilhos (ex.: \"livrinho,\"), marcando o número dele ou respondendo a uma mensagem dele. No privado, é só mandar a mensagem.",
      "No grupo ele só responde quando é chamado (gatilho, marcação ou resposta a uma mensagem dele): para continuar a conversa, responda à última mensagem dele ou chame de novo. Mensagem sem chamar, mesmo logo depois de ele responder, ele ignora.",
      "No privado ele só atende quem é da equipe; cliente, parceiro ou número desconhecido recebe uma vez por dia o aviso de que não tem permissão.",
      "Ele responde como quem escreveu, com as permissões dessa pessoa: o telefone do WhatsApp precisa estar no cadastro do usuário (Configurações › Usuários), como Telefone ou em \"Outros telefones\". Telefone sem usuário não recebe resposta.",
      "Celular da empresa usado por alguém da equipe: o administrador o coloca em \"Outros telefones\" do usuário dessa pessoa. O Livrinho responde a esse número como ela, e o que for feito por ele fica no nome dela. No privado, esse número só lê os grupos em que ELE está.",
      "Para ligar (admin): em Configurações › Empresa › Integrações, preencha \"WhatsApp — Livrinho no grupo\" com o endereço da ponte e a chave do bot. Depois, em Configurações › Integrações › WhatsApp, clique em Conectar: o sistema cria o app \"Bot do WhatsApp\" e entrega o token direto para a ponte (ninguém vê nem cola token). Clicar em Conectar de novo troca o token: o antigo continua valendo até a ponte usar o novo (no máximo 24 h), então o bot não cai se a entrega falhar no meio. Token vazado: em Integrações › Aplicativos, \"Gerar novo token\" corta o antigo na hora.",
      "Na mesma aba: leia o QR code com o celular do bot (WhatsApp › Dispositivos conectados), marque os grupos em que ele responde, ajuste a lista de gatilhos e ligue ou desligue o privado.",
      "Número banido ou trocado: Trocar número gera um QR novo para o outro celular; grupos, gatilho e token continuam. Só falta pôr o número novo nos grupos.",
      "Token vazado: Reconectar gera outro na hora e o anterior para. Bloquear o app em Integrações › Aplicativos desliga o bot para todo mundo.",
      "Ações (lançar débito, anotar, abonar dia…): ele mostra o resumo e, embaixo, como confirmar. Quem decide é o sistema, não a IA: só confirma se a SUA próxima mensagem for exatamente \"sim\", \"s\", \"confirmo\", \"confirma\", \"pode\", \"pode sim\", \"ok\", \"isso\" ou 👍 — ou trouxer o código de 4 letras/números mostrado na prévia (ex.: \"confirma KP27\"). Qualquer outra resposta (\"pronto, pode montar\", uma pergunta, uma correção) não grava e descarta a proposta; para mudar algo, é só dizer o quê que ele monta outra. Com várias propostas de uma vez, \"sim\" confirma todas e o código confirma só aquela. No grupo, responda à mensagem dele (ou comece com o gatilho). O pedido vale 10 minutos e as ferramentas de escrita precisam estar liberadas para a pessoa em Integrações › Permissões.",
      "Só quem pediu confirma: a mensagem de outra pessoa (mesmo no grupo) não aprova nem descarta a proposta de ninguém.",
      "Fotos e PDFs também: ao chamar o bot respondendo a uma foto/PDF, ele recebe aquele arquivo; sem citar nada, recebe as fotos/PDFs mandados na conversa nos últimos 15 minutos (até 3). Ex.: o Leonardo manda o comprovante do pix e a foto da placa, e alguém escreve \"livrinho, registra essa manutenção\": ele lê valor, data, recebedor e placa, propõe a manutenção e anexa o comprovante (você confirma respondendo à mensagem dele). Foto em HEIC (iPhone) não é lida.",
      "Dá para montar um registro aos poucos, marcando mensagem por mensagem: \"livrinho, inicia o registro dessa manutenção\", depois respondendo a cada arquivo com \"vincula essa imagem\", \"esse é o comprovante\", \"e esse km\". Ele guarda os arquivos da conversa por 3 horas, diz o que tirou de cada um e o que falta, e no fim propõe o registro com todos anexados.",
      "Áudios nos grupos liberados são transcritos sozinhos. Para saber o que alguém disse: no grupo, responda ao áudio chamando o bot (ex.: \"livrinho, o que ele disse?\") — ele responde sobre AQUELA mensagem e todo mundo vê; ou, discreto, pergunte no privado do bot (\"o que o Leo disse nos últimos áudios do grupo?\"). No privado ele só lê os grupos liberados em que você também está (conferido no próprio WhatsApp), pelos últimos 7 dias. A transcrição é automática e pode ter erros.",
      "Quando ele oferece opções (\"qual destes você quis dizer?\"), elas vêm numeradas: responda com o número ou o nome.",
      "O que ele fez fica na Auditoria com o nome da pessoa e do app.",
    ].join("\n"),
  },
  {
    id: "documentos",
    area: "Primeiros passos",
    title: "Documentos",
    keywords: ["documentos", "arquivo", "anexar", "pdf", "crlv", "cnh do cliente", "pasta", "arrastar arquivo", "colar print", "ctrl+v", "comprovante", "word", "docx", "arquivo do word", "mandar word para o livrinho", "colar contrato no livrinho", "texto cortado", "mensagem cortada"],
    text: [
      "Configurações › Documentos: todas as pastas (veículos, clientes, locações, empresa…). Cada tela também tem a sua seção de documentos para enviar e ver.",
      "Em todo lugar de anexo (comprovante de recebimento, documentos, manutenção, dívidas, vistoria, CRLV, documentos do cliente…) dá para clicar no botão, ARRASTAR o arquivo para a área tracejada ou COLAR um print com Ctrl+V — o arquivo vai para o anexo do diálogo aberto (ou o que está sob o mouse).",
      "Pelo chat: mande a foto/PDF e diga de quem é (\"essa é a CNH do Fulano\") que o assistente guarda no cadastro.",
      "O Livrinho também lê arquivos do Word (.docx, até 15 MB): ele lê o texto com a formatação simples (títulos, negrito, listas, tabelas), e o arquivo original fica guardado como veio. Imagens dentro do Word ele não vê; o Word antigo (.doc) não é aceito — salve como .docx ou PDF.",
      "Também dá para colar o texto inteiro de um contrato direto na mensagem (até 150 mil caracteres, mais que um contrato longo). Se passar disso, o Livrinho avisa que a mensagem foi cortada.",
    ].join("\n"),
  },
];

/** Words that say nothing about the subject ("qual é o link que…"). */
const FILLER = new Set(
  "a o as os e é de da do das dos em no na nos nas um uma uns umas que qual quais como onde pra para por pro com sem se eu me meu minha gente nós a gente voce você vc isso isto esse essa ser ter faz fazer faço posso pode tem ai aí lá la ja já ou mais muito".split(
    " ",
  ),
);

const words = (text: string) =>
  soundOf(text)
    .split(" ")
    .filter((w) => w.length > 1 && !FILLER.has(w));

/** 0–1, both ways: the subject's words found in the phrase AND the phrase's words found in the subject. */
function phraseScore(subject: string[], phrase: string[]): number {
  if (!subject.length || !phrase.length) return 0;
  const near = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && similarity(a, b) >= 0.8);
  const covered = (from: string[], into: string[]) => from.filter((w) => into.some((x) => near(w, x))).length / from.length;
  return (covered(subject, phrase) * 2 + covered(phrase, subject)) / 3;
}

/** Sections that match the subject (best first); empty or unrelated subject = none. */
export function findGuideSections(subject: string, max = 3): GuideSection[] {
  const said = words(subject);
  if (!said.length) return [];
  return SYSTEM_GUIDE.map((section) => ({
    section,
    score: Math.max(...[section.title, ...section.keywords].map((p) => phraseScore(said, words(p)))),
  }))
    .filter((x) => x.score >= 0.55)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((x) => x.section);
}

/** The section text with the app addresses filled in. */
export function renderGuide(section: GuideSection, urls: { gestao: string; cliente: string }): string {
  return section.text.replaceAll("{gestao}", urls.gestao).replaceAll("{cliente}", urls.cliente);
}
