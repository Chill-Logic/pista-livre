# Handoff — Livrinho, plataforma Locari e próximos passos (2026-11-12)

Estado da sessão longa de 11–12/11/2026 (Livrinho, cobrança proporcional, contrato de parceiro,
versão/health, manual do sistema…). Leia também `docs/handoff-api-v1.md` e, no webapp,
`docs/handoff.md` + `CLAUDE.md`.

## No ar (conferir em `/api/health` e `/version.json`)

| | Versão | Commit | Repo / branch de trabalho |
|---|---|---|---|
| Backend | **1.2.0** | `0ddccf7` | `pista-livre`, branch `feat/api-v1-spa` (→ `main` = deploy Railway) |
| Webapp | **1.0.2** | `17cea32` | `pistalivre-webapp` (worktree `pistalivre-webapp-ia`, branch `feat/ia-rascunho-anexos` → `main` = deploy Vercel) |

- `GET https://pistalivrelocacoes.com.br/api/health` → `{status, appVersion, commit, startedAt}`
- `GET https://app.gestao.pistalivrelocacoes.com.br/version.json` → `{appVersion, commit, builtAt}`
- **Regra de publicação**: subir o `version` do `package.json` (patch = correção, minor =
  funcionalidade, major = mudança grande), tag `vX.Y.Z` no git, push na `main` **só com o aval do
  dono**, e só dizer "no ar" quando o endpoint mostrar a versão nova.

## Decisões do dono (valem para o que vier)

- **Plataforma = Locari** (Pista Livre é o piloto). Assinatura "© {ano} Locari · Mantido e
  desenvolvido por Chillogic" (`src/constants/platform.ts` no webapp; molecule `Credits`).
- **Assistente = Livrinho** ("Livrinho AI"): tom leve, frases sorteadas (abertura, status,
  sugestões), nunca texto fixo repetido.
- **Escopo fechado**: o Livrinho só trata da Pista Livre (regra no prompt + trava no servidor pelo
  classificador `help-intent.ts`: fora do escopo e sem ferramenta usada → recusa padrão).
- **Ajuda na tela só quando pedida** ("onde acho isso?", "me ensina a cadastrar"): classificador
  em paralelo + `guiar_na_tela`. No editor de contrato/proposta, nunca.
- **Na dúvida, opções em botões** (`oferecer_opcoes`); **nome parecido sempre confirma antes**
  (trava no servidor descarta resposta sobre "chute").
- Locação de bens móveis **não exige NF** (SV 31 do STF).
- **Sem saída de dinheiro pelo sistema** (pix out, pagar): sempre por fora.
- Ideia anotada, **não fazer sem pedido**: botão "Cobrar o saldo devedor" (cancela as vencidas da
  diária e emite uma cobrança única/parcelada).

## O que existe no Livrinho (backend `src/lib/ai-tools`, rota `src/app/api/v1/ai/chat/route.ts`)

- Leitura de tudo da operação/financeiro + `ler_contrato` (com link do PDF), `ver_empresa`,
  `buscar_documentos` (com link `/gestao/documentos/:id`), `ver_vistoria` (link da página e de cada
  foto), `buscar_veiculos` (km atual = leitura mais recente de vistoria/manutenção).
- **Manual do sistema**: `system-guide.ts` + ferramenta `como_usar_o_sistema` (sempre ligada).
  **Atualizar o manual quando um fluxo mudar**, senão ele ensina o caminho antigo.
- Busca tolerante a erro (`core/shared/fuzzy.ts`, `fuzzy-fallback.ts`): sem resultado exato devolve
  "parecidos".
- Escritas com confirmação: cadastrar cliente (por foto/PDF), criar locação em rascunho, anexar
  documento ao cliente **atualizando CNH/RG/endereço/estado civil**, CRM, rascunho de contrato.
  Depois de confirmar/salvar, o chat manda "Pode seguir." sozinho e a IA continua o pedido.
- Chat ao vivo por SSE (`Accept: text/event-stream`), histórico com "[Consultei: …]", ritmo das
  consultas na tela (1–1,8 s cada, `step-pacer.ts`), "Trabalhou por Xs ›" embaixo da resposta,
  links clicáveis com copiar, ditado por voz (Web Speech), caixa de mensagem estilo app.

## Pendente / próximo trabalho

1. **Manutenções retroativas** (o dono vai juntar conversas do WhatsApp com fotos e áudios de
   clientes). Plano combinado:
   - ele exporta cada conversa **com mídia** (.zip) numa pasta;
   - transcrever os áudios com o projeto `C:\Users\jhona\Documents\Dev\CL\whisper`
     (`uv run transcrever <pasta> --contexto "moto, oficina, <nomes>"`, GPU RTX 4060);
   - ler texto + fotos de recibo e montar **planilha de rascunho** (placa, data, tipo, serviços, km,
     valor, oficina, descrição, **de onde veio**; incertos marcados) para o dono revisar;
   - importar pela **API v1** (não direto no banco): prévia sem gravar → gravação com confirmação,
     recibos anexados (um arquivo por request); acesso de staff dado pelo dono na hora;
   - apagar as cópias de trabalho no fim (dados pessoais).
2. Ideias levantadas na análise do grupo do WhatsApp (não pedidas ainda): gerar PDF e mandar
   para assinatura pelo chat, editar cobrança/trocar vencimento com confirmação, histórico de
   inadimplência por cliente, onboarding/criação de usuário, Livrinho no WhatsApp (Evolution).
3. Plataforma Locari (só conversa): dois planos (conta própria × gerenciado com subconta Asaas),
   módulos (Gestão base; Portal do cliente e Área do parceiro à parte), preços sugeridos
   (~R$ 15/moto Gestão…). Perguntas ao comercial do Asaas: subcontas, split para conta não-filha,
   vincular conta existente. O dono pode pedir um documento de proposta para o Gabriel.

## Projeto novo: `C:\Users\jhona\Documents\Dev\CL\whisper`

CLI Python (uv, Python 3.12) com faster-whisper `large-v3-turbo` na GPU; baseado no `dalila-ai`
sem as correções médicas. `uv sync` feito, modelo baixado. Git local (sem remoto). `.gitignore`
bloqueia áudios/transcrições. README com o uso.

## Dev local (gotchas desta máquina)

- Banco: container `pista-livre-db-1` em `localhost:5434` (o `.env` aponta 5433: sobrescrever
  `DATABASE_URL`). Docker Desktop pode estar desligado: `Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe"`.
- Backend: `DATABASE_URL=postgresql://postgres:postgres@localhost:5434/pista_livre PORT=3100 npx tsx --env-file-if-exists=.env server.ts`
  (a 3000 é do svchost). A 1ª requisição demora a compilar.
- Webapp: `VITE_API_URL=http://localhost:3100/api node node_modules/vite/bin/vite.js --host --port 5173 --strictPort`.
- Login: `admin@pistalivre.dev` / `admin123` (POST `/api/v1/auth/login`). Puppeteer do
  `pista-livre/node_modules/puppeteer`; IA não está configurada no local (simular `/ai/chat` e
  `/ai/me` interceptando a request, inclusive o OPTIONS).
- Ferramentas da IA não podem importar nada que puxe `next/*`. Testes `node:test` com
  `npx tsx --test <arquivo>`. Para rodar ferramentas fora do Next: importar `@/infra/container`
  antes do `catalog` (senão dá ciclo de import).
- Scripts Python inline em heredoc estragam `\n`, `\b`, `\p{…}`: escrever o script num arquivo
  (Write) ou corrigir com Edit depois.
