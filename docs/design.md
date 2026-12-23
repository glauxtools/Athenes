# Athenes: design system

Como a interface do Athenes se parece e se comporta. Leia antes de criar ou mudar tela, painel, janela ou ícone.

Os valores daqui saíram do código em uso (23/12/2026, v254). Se o código e este documento divergirem, corrija um dos dois na mesma entrega.

> **Interface não é documento.** Isto vale para o que fica *em volta* da folha. O que a pessoa escreve (fonte, margem, cor, moldura) segue o tema do documento, em `mm` e `pt`, e passa por [`athenes_pacote_estilo.js`](../src/core/athenes_pacote_estilo.js) (regra 3 do [AGENTS.md](../AGENTS.md)). Nenhum CSS da interface pode alterar `.ath-folha-a4`.

| Onde fica | O quê |
| --- | --- |
| [`athenes_tema_caneta.css`](../src/css/athenes_tema_caneta.css) | A aparência atual (`--pen-*`). É o **último** CSS carregado e manda na aparência |
| [`athenes_base.css`](../src/css/athenes_base.css) | Base: `.ath-btn`, campos, medidas (`--ath-*`) |
| [`athenes_icones.js`](../src/ui/athenes_icones.js) | Ícones (`svgIcone(nome, tamanho)`) |

O nome "caneta" ficou do visual antigo, desenhado à mão. Hoje é letra normal com contorno reto.

## 1. Princípios

1. **A folha é a estrela.** A interface é discreta em volta dela. Nada pisca, flutua ou cobre o texto enquanto se escreve.
2. **Contorno reto, sem sombra.** Linha azul-escura de 1,5 px separa as peças. Sombra só no que está por cima de tudo (janela, menu) e na estante.
3. **Azul é Escrita, laranja é Leitura.** Azul também é ação. Laranja marca onde a pessoa está e o que merece atenção.
4. **Um destaque por vez.** Se a pasta ativa está em laranja forte, o resto da tela fica quieto.
5. **Escreve-se na folha.** Painel lateral é para ajuste fino, nunca o único caminho.
6. **Dá para ler e dá para acertar.** Texto com contraste de 4,5:1 ou mais, nunca abaixo de 11 px. Alvo de 28 px no mouse e 44 px no toque.
7. **Funciona sem internet.** Fonte, ícone e imagem da interface vivem no repositório.

## 2. Cor

Use sempre a variável. Código novo usa `--pen-*`; `--ath-*` e `--glx-*` continuam por causa do código antigo.

### Tinta e papel

| Variável | Valor | Uso |
| --- | --- | --- |
| `--pen-ink` | `#22344F` | Contorno e texto principal |
| `--pen-ink-soft` | `#4A5A74` | Texto de apoio |
| `--pen-ink-faint` | `#8C99AE` | **Só enfeite** (2,9:1). Não use em texto |
| `--pen-paper` | `#F4F7FB` | Fundo do app |
| `--pen-sheet` | `#FFFFFF` | Painel, janela, campo |
| `--pen-sheet-2` | `#F1F5FA` | Caixa dentro de painel, rodapé de janela |
| `--pen-kraft` | `#E8EEF6` | Barra lateral |
| `--pen-kraft-hover` | `#DCE6F2` | Mouse sobre item da lateral |

### Azul e laranja

| Variável | Valor | Uso |
| --- | --- | --- |
| `--ath-primary` | `#314F79` | Botão principal, link (branco em cima: 8,3:1) |
| `--pen-blue-1` | `#E6EFFA` | Mouse sobre item, fundo leve |
| `--pen-blue-2` | `#CFE0F5` | Selecionado, aba Escrita, topo de janela |
| `--pen-blue-3` | `#243C5E` | Mouse sobre o botão principal |
| `--pen-orange-1` | `#FFEBD9` | Mouse sobre botão comum |
| `--pen-orange-2` | `#FFD3AD` | Aba Leitura, etiqueta, foco |
| `--pen-orange-3` | `#F5A15F` | Sublinhado de título, ponto de aviso |
| (sem variável) | `#E8803A` | Pasta ativa, com texto `--pen-ink` (4,5:1). Letra branca aqui não passa |

### Texto por fundo

Contraste medido; o mínimo é 4,5.

| Cor | Branco | Papel | Lateral | Azul 2 | Laranja 2 | Uso |
| --- | --- | --- | --- | --- | --- | --- |
| `--pen-ink` | 12,6 | 11,7 | 10,8 | 9,3 | 9,1 | Tudo |
| `--pen-ink-soft` `#4A5A74` | 7,0 | 6,5 | 6,0 | 5,2 | 5,0 | Apoio, em qualquer fundo |
| `--ath-muted` `#64748B` | 4,8 | **4,4** | **4,1** | **3,5** | **3,4** | Só no branco. Fora dele, use `--pen-ink-soft` |
| `--pen-orange-text` `#9A4110` | 6,7 | 6,2 | 5,7 | 5,0 | 4,8 | Texto laranja |
| `--pen-danger` `#B42318` | 6,6 | 6,1 | 5,6 | 4,9 | 4,8 | Excluir, erro |
| `--pen-warn` `#92400E` | 7,1 | 6,6 | 6,1 | 5,3 | 5,1 | Aviso |
| `--pen-ok` `#047857` | 5,5 | 5,1 | 4,7 | **4,1** | **4,0** | Sucesso, em fundo claro |

`#94A3B8` (2,6:1), `--ath-ok` `#10B981`, `--ath-warn` `#F59E0B`, `--ath-danger` `#EF4444` e `--ath-info` `#3B82F6` **não servem para texto**. Use em ponto, ícone grande ou barra.

Cor nunca é o único sinal: junte ícone ou palavra.

## 3. Letra

Nunito em toda a interface, servida do próprio repositório. Os tamanhos são só estes:

| Variável | Tamanho | Uso |
| --- | --- | --- |
| `--pen-fs-xs` | 11 px | Contador, etiqueta, dica curta. É o piso |
| `--pen-fs-sm` | 12 px | Rótulo de campo, texto de apoio |
| `--pen-fs-md` | 13 px | Botão, campo, item de lista |
| `--pen-fs-lg` | 14 px | Texto comum, aba |
| `--pen-fs-xl` | 16 px | Título de painel e de janela. Também o campo no celular (abaixo de 16 px o iPhone dá zoom sozinho) |
| `--pen-fs-2xl` | 19 px | Título de aviso vazio |

Pesos: 400 texto, 600 botão, 700 título e rótulo. Sem 750 ou 800.

Título de painel: maiúsculas, 700, sublinhado laranja de 2 px. Só no primeiro nível; dentro do painel, título normal.

## 4. Forma e espaço

| Peça | Canto | Contorno |
| --- | --- | --- |
| Painel, janela, faixa | 10 px (`--pen-r-panel`) | 1,5 px `--pen-ink` |
| Botão, aba, item de lista | 6 px (`--pen-r-btn`) | 1,5 px `--pen-ink` |
| Campo | 5 px (`--pen-r-field`) | 1,5 px `--pen-ink` |
| Contador, etiqueta | 999 px | 1,2 px `--pen-ink` |
| Divisória interna | reto | `--pen-dash` (1,5 px `#D5DEEA`) |

Espaços: `--pen-sp-1` 4, `--pen-sp-2` 8, `--pen-sp-3` 12, `--pen-sp-4` 16, `--pen-sp-5` 24 px. Topo 56 px, lateral 260 px, inspetor 320 px.

**Larguras de tela:** celular até 640 px, tablet até 1024 px, computador estreito até 1180 px. Não crie outro corte sem motivo anotado no CSS.

**Camadas (`z-index`):**

| Faixa | O quê |
| --- | --- |
| 1 a 9 | Dentro do bloco ou da folha |
| 20 a 101 | Painéis, estante, livro aberto, estúdio de PDF |
| 1050 a 1300 | Menus do topo do editor |
| 2200 a 2600 | Balões de PDF, tradução e citação |
| 9000 a 9600 | Ações no cursor, menus de contexto, comentário |
| 10000 a 10060 | Sugestão, dica de semântica |
| 99999 | Janela |
| 100001 a 100006 | Seleção em lote, janela Mover, menu aberto por cima de janela |
| 100020 | Aviso |

## 5. Componentes

### Botão

Use `.ath-btn` em tudo que for novo. `.glx-btn` é a família antiga do inspetor, já repintada; não crie outra.

| Tipo | Classe | Aparência |
| --- | --- | --- |
| Principal | `.ath-btn .ath-btn-primary` | Azul cheio, letra branca. Um por área |
| Comum | `.ath-btn` | Branco, contorno. Mouse: `--pen-orange-1` |
| Pequeno | `.ath-btn .ath-btn-sm` | O mesmo, em painel |
| Só ícone | `.ath-btn .ath-btn-icon` | 34×34 (28 no mínimo em barra apertada, 44 no toque), com `aria-label` e dica |
| Perigo | `.ath-btn` com `--pen-danger` | Branco com letra vermelha |

Texto do botão é verbo ("Criar e Abrir"). O texto de ajuda que cita um botão usa o nome exato dele.

### Campo

Altura 35 px, contorno 1,5 px, canto 5 px, letra 13 px. Foco: anel `0 0 0 3px --pen-orange-2`. Rótulo sempre visível acima.

### Janela

Monte sempre com `.ath-modal-backdrop > .ath-modal > .ath-modal-head + .ath-modal-corpo + .ath-modal-foot`. Outro nome de classe não tem estilo, e a janela abre fora da tela (já aconteceu com duas; `tests/telas_icones_e_zoom.test.js` exige estilo para toda classe `ath-modal…`).

Topo em `--pen-blue-2` com título e X; miolo rola; rodapé em `--pen-sheet-2` com os botões à direita, principal por último. Esc fecha; o foco entra na janela ao abrir e volta a quem abriu. O X tem `aria-label` e 44 px no toque.

### Aba

Escrita ligada em azul 2, Leitura ligada em laranja 2. Abas dentro de janela: texto com sublinhado laranja, sem caixa.

### Pasta e lista

Item de 34 px (44 no toque), ícone à esquerda, contador à direita. Nome longo corta com reticências e mostra inteiro na dica. Ativa: `#E8803A` com texto `--pen-ink`.

### Estante

Livro, caderno e fichário são enfeite que também funciona, então o conteúdo vem antes do desenho:

- no celular são três por prateleira, em escala; a capa encolhe, mas o título continua legível (11 px **depois** da escala);
- ações com 44 px no toque, reunidas em um botão "Mais ações";
- a estante aparece sempre inteira; vazia, leva um bilhete na frente com o botão que resolve.

### Aviso

Sempre por `mostrarAviso()`. Aparece embaixo, ao centro, acima da faixa de blocos, do teclado e da barra de seleção; nunca cobre abas, busca nem os botões de uma janela aberta. Tem até duas linhas e um X. O aviso fixo (`ms: 0`) espera a janela fechar para aparecer. Janela com fundo próprio (classe nova que cobre a tela) entra na lista `body:has(...)` de `athenes_tema_caneta.css`.

Se pede uma ação ("conecte o Google Drive"), leva o botão que faz isso (`acao: { rotulo, icone, fn }`). Some sozinho, **menos o de risco de perder texto**, que fica até o risco acabar ou a pessoa fechar (`ms: 0`).

### Folha e inspetor

- Contorno de bloco, alça e linha de ordem aparecem só com mouse ou seleção. Nunca saem no PDF.
- Até 1180 px de largura, as barras laterais viram gavetas por cima da folha: começam fechadas ao estreitar a janela e abrem uma por vez. O estado delas é lembrado à parte do das barras da tela larga.
- Zoom: 28 px no mouse e 44 px de área no toque, sem encostar no contador de palavras.
- Inspetor em grupos que abrem e fecham, do mais usado ao mais raro.
- Medida sempre com unidade: `mm` para página, `pt` para letra.

## 6. Vazio, espera e erro

- **Vazio:** ícone, uma frase do que vai aparecer ali e **um botão** que resolve.
- **Espera:** até 300 ms, nada; até 2 s, indicador no próprio botão; acima disso, diga o que está acontecendo.
- **Erro:** o que houve e o que fazer, perto de onde aconteceu.
- **Risco de perder texto** é o aviso mais importante do app: fica visível até resolver e traz o botão. Com uma janela aberta, espera ela fechar e volta sozinho.

## 7. Ícones

- Traço, sem emoji. Grade de 24, traço de 2 px, ponta redonda. Tamanhos: 16 em botão, 18 na barra, 20 em título.
- Sempre por `svgIcone(nome, tamanho)`. Ícone que falta entra em `athenes_icones.js`; não cole SVG solto na tela.
- **Não use caractere como ícone** (✕ ▾ ○ ● ⋯ ? ‹ ›); `tests/telas_icones_e_zoom.test.js` e `tests/janelas_secundarias.test.js` conferem. Exceções: `<option>`, que não aceita SVG (menus da tabela), e marcadores de lista do documento, que são conteúdo, e o `›` que separa um caminho.
- Um desenho, um significado.

## 8. Teclado e acesso

- Tudo que se clica alcança com Tab, com foco visível (anel laranja).
- Botão é `<button>`, link é `<a>`.
- Atalhos ficam em `athenes_atalhos.js` e aparecem na ajuda.
- Livro, caderno e fichário animam sempre, mesmo com "reduzir animações" no aparelho; só o modo de menos movimento do próprio Athenes desliga. No resto da interface, `prefers-reduced-motion` troca deslocamento por troca de cor.
- Animação da interface de 120 a 200 ms. Livro e caderno podem ir a 600 ms.

## 9. Antes de entregar uma tela

- [ ] Só variáveis de cor, letra e espaço deste documento
- [ ] Texto com 11 px ou mais e contraste de 4,5:1 no fundo real
- [ ] Alvo de 28 px no mouse e 44 px no toque
- [ ] Um botão principal e um destaque por área
- [ ] Ícone de `athenes_icones.js`, com nome acessível
- [ ] Vazio, espera e erro resolvidos
- [ ] 375, 768 e 1440 px, sem corte nem rolagem lateral
- [ ] A folha e o PDF continuam iguais
- [ ] Atributo visual novo **do documento** foi para o pacote de estilo
- [ ] `npm test` verde; `CACHE_NAME` em `sw.js` (e o `?v=` do CSS, se houver) subiu

## 10. Dívida conhecida

Medido no código em 23/12/2026. A regra vale para tudo que for novo; o antigo melhora quando a tela for tocada.

| O quê | Hoje | Alvo |
| --- | --- | --- |
| `style="..."` escrito dentro do JS da interface | 1.560 | Classe no CSS |
| `!important` | cerca de 1.150, muitos para vencer esses estilos | Só no tema, e caindo |
| `#314F79` escrito à mão | 585 | `var(--ath-primary)` |
| Tamanhos de letra | 49 | 6 |
| Cantos | 61 | 5 |
| Sombras | 178 | Janela, menu e estante |
| Famílias de botão | 2 (`.ath-btn`, `.glx-btn`) | 1 |
| Sobras do visual desenhado (`Kalam`, `--pen-frame-*`) | no tema | Remover |
| Caractere no lugar de ícone | `❝` no contador da capa do livro; `✓` em textos curtos ("Copiado! ✓", "Salvo ✓") | `svgIcone` |
| Botão com menos de 44 px no toque | painel de propriedades, barra da figura, painel de relações | 44 px |
