# temporal-properties - Webcam e Tela principal

Gerado em: 2026-08-14
Sessao/contexto: 019ffdd7
Tipo de registro: implementacao

## Card

Arquivo do card: nao fornecido.

Resumo:

- Criar um elemento de timeline que substitui temporariamente propriedades da Webcam ou da Tela principal e restaura automaticamente a configuracao-base ao terminar.

## Pedido Do Usuario

Pedido literal:

> Eu quero criar um elemento novo chamado de temporal properties. Ele vai mudar de forma temporaria as propriedades de um target.

> Durante a timeline desse elemento, a webcam vai ter outras configuracoes. Ao terminar, ela volta ao normal.

> Esse elemento deve ter tambem transicoes; use as mesmas transicoes que existem hoje para o swap.

> Webcam e tela principal apenas

Classificacao:

- Pedido explicito: novo elemento `Temporal Properties`.
- Pedido explicito: targets Webcam e Tela principal.
- Pedido explicito: restauracao automatica fora do intervalo.
- Pedido explicito: transicoes `none`, `fade`, `slide` e `scale`, iguais as opcoes do Swap.

## Interpretacao E Inferencias

- Inferencia operacional: a regiao armazena snapshots proprios; ela nao muta `webcamStyles`, `webcamPosition`, `isWebcamVisible` ou `frameStyles` globais.
- Webcam: visibilidade, posicao, tamanho, shape/radius, flip, crop, borda e sombra.
- Tela principal: padding, radius, borda e sombra.
- Fora do escopo: `webcamLayout`, background e aspect ratio, pois afetam a composicao inteira e nao somente o target.
- Transicao: entrada e saida usam o mesmo progresso simetrico do Swap; `slide` e `scale` mantem um unico draw do target para nao duplicar sombra.
- Propriedades numericas e cores RGBA interpolam; booleanos e enums trocam no meio da transicao.

## Implementacao Ou Alteracao

- Adicionado o contrato `TemporalPropertiesRegion`, com snapshots separados para Webcam e Tela principal.
- Adicionadas criacao, selecao, movimentacao, resize, duplicacao, exclusao, undo/redo e precedencia por lane.
- Adicionados botao `Temporal`, bloco ciano na timeline e painel target-specific.
- Webcam: visible, placement, size, shape/radius, flip, crop, border e shadow.
- Tela principal: padding, radius, border e shadow.
- Adicionada persistencia `.rsproj`, restauracao de contexto e payload de exportacao; ausencia do novo campo resulta em `{}`.
- Renderer compartilhado aplica e restaura os overrides sem mutar o estado-base.
- `fade` interpola propriedades/visibilidade; `slide` e `scale` usam uma unica camada e retornam exatamente ao retangulo-base nas bordas.
- No side-by-side, ocultar a Webcam expande a Tela principal durante a transicao e reverte ao sair.

## Commits Relacionados Ao Card

Nenhum commit relacionado.
Motivo: o usuario nao solicitou commit deste novo lote.

## Validacao

- `node --test src/lib/temporal-properties.test.ts`: 4/4 testes passaram.
- `node --test src/lib/swap.test.ts`: 4/4 testes passaram.
- `npx tsc --noEmit`: passou.
- ESLint focado nos arquivos tocados: passou, zero warnings.
- `npm run build`: passou; renderer, main e preloads gerados.
- `git diff --check`: passou; somente avisos esperados de LF/CRLF.
- Electron compilado: botao, bloco de timeline e painel Webcam foram confirmados visualmente no projeto real aberto.
- SCC result:
  - Scope: arquivos-base comparados + novos arquivos do elemento.
  - Baseline: 8 arquivos, complexity 1429, ULOC 5385, DRYness 0.64.
  - Atual: 10 arquivos, complexity 1495, ULOC 5932, DRYness 0.64.
  - Classification: Neutral; crescimento proporcional ao contrato, renderer, painel e dois novos modulos.
  - Action: no refactor needed.

## Riscos E Pendencias

- Reproducao visual completa das entradas/saidas dos quatro modos, nos dois targets, nao foi concluida porque houve entrada simultanea do usuario na janela durante a automacao.
- Exportacao curta com comparacao quadro a quadro ainda nao foi executada; preview e exportacao usam o mesmo `drawScene`.

## Proximo Teste Esperado

- Criar uma regiao para cada target, atravessar as duas bordas em `fade`, `slide` e `scale`, e comparar Preview com uma exportacao curta.
