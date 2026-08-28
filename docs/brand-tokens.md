# Pista Livre — Sistema de cores (design tokens)

Regra que rege tudo: **60 / 30 / 10**.
60% neutro claro (fundos), 30% neutro escuro + branco (texto, cabeçalhos), **10% vermelho** (acento).
O vermelho nunca preenche áreas grandes — ele aponta, não decora.

---

## 1. Paleta base (primitivos)

Os valores crus. Não use direto na interface; use os tokens semânticos da seção 2.

| Token | Hex | Amostra mental |
|---|---|---|
| `red-500` | `#E4141B` | vermelho da marca |
| `red-600` | `#B01015` | vermelho escuro (hover) |
| `red-700` | `#8A0C10` | vermelho pressionado |
| `white`   | `#FFFFFF` | branco puro |
| `gray-50` | `#FAFAF9` | off-white (fundo) |
| `gray-100`| `#F4F4F5` | fundo alternado |
| `gray-200`| `#E4E4E7` | bordas |
| `gray-300`| `#D4D4D8` | bordas fortes |
| `gray-400`| `#A1A1AA` | texto muted / ícones |
| `gray-600`| `#52525B` | texto secundário |
| `gray-700`| `#3F3F46` | divisores em fundo escuro |
| `gray-900`| `#1C1C1F` | grafite (o "preto" da marca) |
| `ink`     | `#18181B` | texto principal |

Cores de feedback (padrão de mercado — mantêm-se fixas):

| Token | Fundo | Texto/ícone |
|---|---|---|
| `success` | `#DCFCE7` | `#166534` |
| `warning` | `#FEF3C7` | `#92400E` |
| `error`   | `#FEE4E2` | `#B42318` |

---

## 2. Tokens semânticos (é ISSO que se usa na tela)

### Ação / marca — o 10%
| Token | Valor | Onde usar |
|---|---|---|
| `color-primary` | `red-500` `#E4141B` | Botão principal, link, aba/menu ativo, destaque-chave. **Um por tela.** |
| `color-primary-hover` | `red-600` `#B01015` | Hover do botão/link primário |
| `color-primary-pressed` | `red-700` `#8A0C10` | Estado pressionado/ativo |
| `text-on-primary` | `white` | Texto/ícone em cima de vermelho |

### Superfícies (fundos) — o 60%
| Token | Valor | Onde usar |
|---|---|---|
| `surface-page` | `gray-50` `#FAFAF9` | Fundo geral da página |
| `surface-card` | `white` `#FFFFFF` | Cards, campos, modais |
| `surface-muted` | `gray-100` `#F4F4F5` | Zebra de tabela, seção sutil |
| `surface-inverse` | `gray-900` `#1C1C1F` | Header, footer, rodapé — é aqui que o "preto" mora |

> **Sidebar/menu de navegação:** acompanham o tema (`surface-card` + `border-default`) — claros no light, escuros no dark; **não** usam `surface-inverse`. Item ativo = `color-primary` sobre `color-primary`/10; hover = `accent`/`surface-muted`. Desktop (`app-sidebar`) e mobile (`mobile-nav`) seguem a mesma paleta.

### Texto
| Token | Valor | Onde usar |
|---|---|---|
| `text-primary` | `ink` `#18181B` | Títulos e corpo |
| `text-secondary` | `gray-600` `#52525B` | Legendas, apoio |
| `text-muted` | `gray-400` `#A1A1AA` | Placeholder, metadados |
| `text-on-inverse` | `gray-50` `#FAFAF9` | Texto sobre `surface-inverse` |

### Bordas
| Token | Valor | Onde usar |
|---|---|---|
| `border-default` | `gray-200` `#E4E4E7` | Borda de card, campo, divisor |
| `border-strong` | `gray-300` `#D4D4D8` | Hover de campo, divisor destacado |
| `border-focus` | `red-500` `#E4141B` | Anel de foco (acessibilidade) |

### Feedback
| Token | Fundo | Texto | Onde usar |
|---|---|---|---|
| `feedback-success` | `#DCFCE7` | `#166534` | "Moto disponível", "Reserva confirmada" |
| `feedback-warning` | `#FEF3C7` | `#92400E` | "Últimas unidades", pendência |
| `feedback-error` | `#FEE4E2` | `#B42318` | Erro de formulário, falha |

---

## 3. A pegadinha do vermelho = erro

Como a marca **é** vermelha, separe os dois papéis:

- **Ação** usa `color-primary` (`#E4141B`) — cheio, chamativo, botão sólido.
- **Erro** usa `feedback-error` (texto `#B42318`, um vermelho mais escuro/fechado) **e sempre com ícone** (`ti-alert-circle`).

Assim "Reservar" (vermelho vivo, sólido) nunca se confunde com "Algo deu errado" (vermelho escuro, discreto, com ícone). Nunca use o vermelho da marca como fundo de mensagem de erro.

---

## 4. Modo escuro

Mesmos papéis, valores trocados. O vermelho da marca sobe um tom pra manter contraste.

| Token | Claro | Escuro |
|---|---|---|
| `surface-page` | `#FAFAF9` | `#1C1C1F` |
| `surface-card` | `#FFFFFF` | `#27272A` |
| `surface-inverse` | `#1C1C1F` | `#111113` |
| `text-primary` | `#18181B` | `#FAFAF9` |
| `text-secondary` | `#52525B` | `#A1A1AA` |
| `border-default` | `#E4E4E7` | `#3F3F46` |
| `color-primary` | `#E4141B` | `#F0353B` |
| `color-primary-hover` | `#B01015` | `#E4141B` |

---

## 5. CSS — pronto pra colar

```css
:root {
  /* Ação / marca */
  --color-primary: #E4141B;
  --color-primary-hover: #B01015;
  --color-primary-pressed: #8A0C10;
  --text-on-primary: #FFFFFF;

  /* Superfícies */
  --surface-page: #FAFAF9;
  --surface-card: #FFFFFF;
  --surface-muted: #F4F4F5;
  --surface-inverse: #1C1C1F;

  /* Texto */
  --text-primary: #18181B;
  --text-secondary: #52525B;
  --text-muted: #A1A1AA;
  --text-on-inverse: #FAFAF9;

  /* Bordas */
  --border-default: #E4E4E7;
  --border-strong: #D4D4D8;
  --border-focus: #E4141B;

  /* Feedback */
  --feedback-success-bg: #DCFCE7; --feedback-success-text: #166534;
  --feedback-warning-bg: #FEF3C7; --feedback-warning-text: #92400E;
  --feedback-error-bg:   #FEE4E2; --feedback-error-text:   #B42318;
}

[data-theme="dark"] {
  --color-primary: #F0353B;
  --color-primary-hover: #E4141B;
  --surface-page: #1C1C1F;
  --surface-card: #27272A;
  --surface-inverse: #111113;
  --text-primary: #FAFAF9;
  --text-secondary: #A1A1AA;
  --text-muted: #71717A;
  --border-default: #3F3F46;
  --border-strong: #52525B;
  --text-on-inverse: #FAFAF9;
}
```

---

## 6. Guia rápido de decisão

- Fundo da tela → `surface-page`
- Bloco de conteúdo → `surface-card` com `border-default`
- Barra de topo / rodapé → `surface-inverse` + `text-on-inverse`
- Sidebar / menu → `surface-card` + `border-default` (acompanha o tema; item ativo em `color-primary`)
- Botão principal ("Reservar") → `color-primary` + `text-on-primary`
- Botão secundário → `surface-card` + `border-default` + `text-primary`
- Título → `text-primary` · apoio → `text-secondary` · placeholder → `text-muted`
- Sucesso/aviso/erro → tokens de `feedback-*` (nunca o vermelho da marca no erro)

Se a tela parecer "vermelha demais", quase sempre é vermelho usado num lugar que devia ser `surface` ou `text`. Tira de lá e devolve pro botão.
