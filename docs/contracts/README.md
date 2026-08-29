# Templates de contrato — modelo

Rascunho de planejamento. Converte os 3 `.docx` atuais para o modelo que a
plataforma vai gerenciar. **Não é código de produção ainda** — é o artefato de
validação do texto, das variáveis e da estrutura de cláusulas.

## Descoberta

Os três `.docx` (base, caução fixo, caução parcelado) são **95% idênticos**. A
**única** diferença é a **Cláusula 3.1 (Caução)** e seu §2º de bloqueio. Logo:

- **1 contrato base** (`locacao-veiculo.base.html`) com um *slot* `{{{caucaoClause}}}`.
- **N variantes de caução** (`caucao.variantes.html`) que preenchem esse slot.
- **Variáveis** `{{...}}` para os dados (cliente, veículo, locação, empresa).
- **Cláusulas particulares** (free-text por locação) para o caso não mapeado.
- **Snapshot + versão** no momento da geração (o contrato assinado não muda se o
  template for editado depois).

Sintaxe de variáveis: estilo Handlebars (`{{x}}`, `{{#each}}`). Os `.docx` usavam
`<<[bloco].[campo]>>` (formato de *modelo do Clicksign*) — aposentado, porque
vamos gerar o PDF nós mesmos e mandar só para assinar (Clicksign = assinatura).

## Dicionário de variáveis

### `customer.*` (LOCATÁRIO)
`name, nationality, maritalStatus, profession, rg, cpf, cnh, cnhIssuedAt,
cnhValidUntil, address, city, state, zip, phone, email`

### `vehicle.*`
`brandModel, year, color, plate, renavam, chassis`

### `rental.*` (⚠ preço/periodicidade moram AQUI, não no veículo)
`startDate, weeklyRate, paymentDayName, paymentMethod, signaturePlaceDate`

### `caution.*` (conforme a variante)
`total, weeklyInstallment, installments[] {label, amount, dueDate},
firstInstallmentAmount, lastDueDate`

### `company.*` (LOCADORA — de config, não digitado)
`legalName, cnpj, address, zip, representative`

## Cenários que o modelo precisa cobrir

1. **Contrato novo (fluxo completo):** cliente + veículo → dados → merge →
   preview editável → gerar PDF → Clicksign → assinado.
2. **Contrato retroativo (histórico):** locações que já rodam ou já venceram,
   feitas antes do sistema. Cadastro **manual** de Rental + Contract, sem passar
   pela geração/assinatura — status direto (`ACTIVE`/`EXPIRED`/`COMPLETED`),
   podendo anexar o PDF assinado já existente (ou nenhum). Mantém histórico.
3. **Documentos do contrato:** a Rental tem seus **próprios** documentos
   polimórficos (`ownerType=RENTAL`) — nota fiscal de reparo, pedido de
   reembolso, comprovantes, vistoria. Reusa o upload/lista/multi-delete que já
   existe. Só faltam as `DocumentCategory` com `ownerType=RENTAL`.

## Lacunas de dados (entram no CRUD)

- **Customer** hoje NÃO tem: `nationality, maritalStatus, profession, rg,
  cnh, cnhIssuedAt, cnhValidUntil, zip`. (Tem name, email, phone, document,
  driverLicense, addressLine, city, state.)
- **Rental** precisa de: `weeklyRate` (hoje é `dailyRate`), `paymentMethod`,
  `paymentDay`, e os campos de **caução** (tipo + total + parcelas).
- **Vehicle**: `rate`/`ratePeriod` deixam de ser usados (colunas ficam, sem uso).
