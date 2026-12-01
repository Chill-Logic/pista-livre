/**
 * The screen the person is on, said in words the agent acts on. The path
 * alone ("/parceiros/abc/contratos/novo") was too cryptic: on the "new
 * partner contract" screen the assistant went looking for an existing
 * contract instead of preparing the new one. Paths come with or without the
 * `/gestao` prefix (the gestão's own domain has none).
 */
const PAGES: { pattern: RegExp; describe: (id: string) => string }[] = [
  {
    pattern: /^\/parceiros\/([^/]+)\/contratos\/novo\/?$/,
    describe: (id) =>
      `A pessoa está na tela de CRIAR UM CONTRATO NOVO para o parceiro de id ${id} (formulário e calculadora ainda não salvos; o parceiro ainda pode não ter contrato nenhum — isso é o esperado). Se ela colar o combinado ou pedir para montar o contrato, use preparar_contrato_de_parceiro com parceiro_id ${id}: a proposta tem "Preencher na tela", que preenche este formulário. Não procure contrato existente para isso.`,
  },
  {
    pattern: /^\/parceiros\/contratos\/([^/]+)\/documento\/?$/,
    describe: (id) =>
      `A pessoa está montando o texto do contrato de parceiro de id ${id} (rascunho vivo): ajuste com ajustar_contrato_de_parceiro e as ferramentas de texto.`,
  },
  {
    pattern: /^\/parceiros\/contratos\/([^/]+)(\/editar)?\/?$/,
    describe: (id) => `A pessoa está no contrato de parceiro de id ${id} (ver_contrato_de_parceiro; repasse de um mês: calcular_repasse)`,
  },
  {
    pattern: /^\/parceiros\/(?!novo\/?$)([^/]+)(\/editar)?\/?$/,
    describe: (id) => `A pessoa está na ficha do parceiro de id ${id} (ver_parceiro).`,
  },
  {
    pattern: /^\/locacoes\/(?!nova\/?$)([^/]+)\/?$/,
    describe: (id) => `A pessoa está na locação de id ${id} (ver_locacao).`,
  },
  {
    pattern: /^\/clientes\/(?!novo\/?$)([^/]+)\/?$/,
    describe: (id) => `A pessoa está na ficha do cliente de id ${id} (ver_cliente).`,
  },
];

export function describePage(page: string): string {
  if (!page) return "";
  const path = page.replace(/^\/gestao(?=\/|$)/, "") || "/";
  for (const { pattern, describe } of PAGES) {
    const match = path.match(pattern);
    if (match) return describe(match[1]);
  }
  return `A pessoa está na tela ${page} do sistema.`;
}
