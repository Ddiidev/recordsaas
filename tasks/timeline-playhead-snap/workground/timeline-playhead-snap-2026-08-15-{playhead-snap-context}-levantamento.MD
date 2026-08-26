# Timeline Playhead Snap - encaixe nas bordas dos elementos

Gerado em: 2026-08-15
Atualizado em: 2026-08-15
Sessao/contexto: playhead-snap-context
Tipo de registro: contexto

## Card

Arquivo do card: nao informado pelo usuario.
Diretorio de contexto criado para a solicitacao: [timeline-playhead-snap](..)

Resumo:

- Registrar a necessidade de fazer o playhead da timeline encaixar na borda temporal mais proxima de um elemento quando estiver dentro de um limiar ainda nao definido.
- O encaixe deve considerar bordas esquerda e direita.
- Este lote e somente de levantamento/documentacao; nenhuma implementacao foi autorizada ou realizada.

## Pedido Do Usuario

Pedido literal:

> No workspace E:\GitHub\recordsaas-solutions, crie ou atualize o documento WIP/contexto apropriado para esta solicitacao: quando a agulha/playhead da timeline estiver muito proxima da borda de um elemento, a borda deve agir como ima e a agulha deve encaixar automaticamente na borda mais proxima, tanto esquerda quanto direita. Registre pedido explicito, ambiguidades e decisoes ainda pendentes (especialmente limiar/distancia do snap, unidade em pixels/tempo, quais elementos participam, prioridade em empate, comportamento durante arraste e possibilidade de desligar), data 2026-08-15, links clicaveis para arquivos relevantes se encontrados, plano de validacao, riscos e commits relacionados (nenhum, salvo evidencia). Antes de escrever, leia AGENTS.md e variantes aplicaveis. Nao implemente codigo. Retorne somente resumo compacto com caminho do WIP criado/alterado e pendencias.

Classificacao:

- Pedido explicito: ao posicionar o playhead suficientemente perto de uma borda temporal, encaixa-lo automaticamente na borda mais proxima; suportar inicio (esquerda) e fim (direita) do elemento.
- Restricoes explicitas: documentar sem implementar codigo; usar a data `2026-08-15`; manter ambiguidades e decisoes em aberto; registrar commits somente se houver evidencia.
- Escopo roteado: editor desktop `recordsaas`, pois playhead e timeline pertencem ao renderer do aplicativo Electron, conforme [roteador do workspace](../../../../AGENTS-PROJECT.MD) e [guia do desktop](../../../AGENTS.MD).

Atualizacao do usuario em 2026-08-15:

> A tolerancia do snap depende do zoom atual e deve seguir o padrao comum de editores. Registre como decisao inferida recomendada uma tolerancia visual constante em pixels de tela, convertida dinamicamente para tempo/unidades da timeline conforme o zoom: zoom aproximado reduz a janela temporal; zoom afastado aumenta a janela temporal. Nao trate o valor exato em pixels como decidido. Acrescente criterios de aceite para consistencia visual entre niveis de zoom e teste nos extremos de zoom. Nao implemente codigo.

Classificacao da atualizacao:

- Pedido explicito: a tolerancia deve acompanhar o zoom atual e manter o comportamento visual comum de editores.
- Restricao explicita: o valor numerico exato em pixels continua sem decisao; nenhuma implementacao deve ser feita neste lote.

## Interpretacao E Inferencias

- Inferencia operacional: "borda" significa inicialmente um instante temporal candidato, normalmente `startTime` para a borda esquerda e `startTime + duration` para a direita. Isso e apenas o modelo para discussao; os tipos participantes continuam pendentes.
- Motivo: as regioes atuais compartilham esses campos em [types/index.ts](../../../src/types/index.ts), e [Timeline.tsx](../../../src/components/editor/Timeline.tsx) ja agrega as regioes renderizadas.
- Inferencia operacional: o encaixe solicitado e da agulha na timeline, nao o antigo snapping visual de bordas de webcam mencionado no [guia do desktop](../../../AGENTS.MD).
- Inferencia operacional: se o snap alterar somente `currentTime`, ele deve continuar sendo estado operacional, sem entrar em undo/redo; essa premissa devera ser confirmada na implementacao.
- Decisao inferida recomendada: representar a tolerancia como uma distancia visual constante em pixels de tela e converte-la dinamicamente para tempo da timeline usando a escala atual, conceitualmente `toleranciaEmTempo = toleranciaEmPixels / pixelsPerSecond`.
- Consequencia esperada da decisao: com zoom aproximado e mais pixels por segundo, a janela temporal diminui; com zoom afastado e menos pixels por segundo, a janela temporal aumenta. A area magnetica permanece visualmente consistente para o usuario.
- Limite da decisao: a unidade visual e a conversao dinamica ficam recomendadas para o planejamento, mas o valor exato de `toleranciaEmPixels` nao foi escolhido.
- Risco da inferencia: "elemento" pode significar todas as regioes, somente clipes de midia, takes, elementos visiveis, elementos da lane ativa ou ainda os limites globais da timeline. Nenhum desses recortes foi assumido como decisao.
- Risco da inferencia: "borda mais proxima" resolve distancias diferentes, mas nao define desempate quando duas ou mais bordas estao exatamente na mesma distancia.

## Implementacao Ou Alteracao

- O que foi feito: criado este WIP de contexto e realizado levantamento estatico do fluxo atual de playhead, scrub e colecao de regioes.
- Por que foi feito: preservar o pedido e as decisoes pendentes antes de qualquer alteracao de comportamento.
- Onde o comportamento atual foi localizado:
  - [Timeline.tsx](../../../src/components/editor/Timeline.tsx): conversao pixel/tempo, scrub pela regua, agregacao das regioes e integracao com o hook de interacao.
  - [useTimelineInteraction.ts](../../../src/hooks/useTimelineInteraction.ts): drag do playhead, coalescencia por `requestAnimationFrame` e flush do tempo final.
  - [editorStore.ts](../../../src/store/editorStore.ts): `useAllRegions`, atualmente com zoom, cut, speed, blur, swap, propriedades temporais, media audio, change sound e floating monitor.
  - [types/index.ts](../../../src/types/index.ts): contratos de `TimelineRegion` e dos takes.
  - [constants.ts](../../../src/lib/constants.ts): constantes atuais da timeline; nao ha limiar de snap do playhead definido.
  - [TakeTrack.tsx](../../../src/components/editor/timeline/TakeTrack.tsx): faixa separada de takes, relevante caso suas bordas devam participar.
- Instrucoes lidas antes deste registro: [AGENTS.MD do workspace](../../../../AGENTS.MD), [AGENTS-PROJECT.MD](../../../../AGENTS-PROJECT.MD) e [AGENTS.MD do desktop](../../../AGENTS.MD). Nao foi encontrado `recordsaas/agent.md` nem outra variante `*_AGENTS.md`/`AGENTS_*.md` aplicavel.
- O que nao foi feito: nenhuma edicao de codigo, escolha de valor padrao, build, teste, SCC, commit, push ou PR.

## Commits Relacionados Ao Card

Repositorio: `E:\GitHub\recordsaas-solutions\recordsaas`

- Branch observada: `main`.
- Base/destino observada: `origin/main`.
- Commits: nenhum commit relacionado a esta solicitacao encontrado ate este ponto.
- Evidencia: busca estatica no historico por combinacoes de snap/playhead/agulha/borda/magnet nao retornou commit correspondente.
- Motivo: somente analise e documentacao foram realizadas; os commits e alteracoes ja presentes no workspace nao possuem evidencia de relacao com este pedido.
- Push/PR: nao realizado.

## Validacao

- Validacoes feitas:
  - leitura das instrucoes aplicaveis e roteamento para o repositorio desktop;
  - busca por WIP anterior equivalente, sem correspondencia para snap do playhead nas bordas;
  - inspecao estatica dos arquivos relevantes listados acima;
  - confirmacao de que o fluxo atual converte pixels e tempo conforme o zoom, mas nao aplica snap ao drag do playhead;
  - busca estatica de commits relacionados, sem resultado.
- Validacoes nao feitas: build, testes automatizados, Electron manual e SCC.
- Motivo das validacoes nao feitas: o usuario proibiu implementacao; este lote altera apenas documentacao e define um plano futuro.
- Memoria Engram: nao consultada/salva porque a ferramenta MCP correspondente nao esta disponivel nesta sessao.

### Plano De Validacao Para A Implementacao Futura

1. Criar testes unitarios para um resolvedor de snap: fora/dentro/exatamente no limiar; bordas esquerda/direita; candidato mais proximo; empate; clamp em `0` e no fim valido.
2. Validar a conversao dinamica pixel-tempo em zoom minimo, intermediario e maximo, mantendo a distancia aparente de snap constante.
3. Validar manualmente no Electron o drag do playhead lento e rapido, da esquerda para a direita e no sentido inverso, incluindo entrada e saida da zona magnetica.
4. Validar sobreposicoes, bordas coincidentes, regioes em lanes diferentes, elemento selecionado versus nao selecionado e areas densas com varios candidatos.
5. Validar separadamente timeline normal, modo take e edicao de timeline de asset, conforme a decisao de escopo.
6. Confirmar que o scrub continua coalescido, o destino final e enviado uma unica vez, playback pausado/retomado e preservado e nenhum snapshot de undo/redo e criado.
7. Caso exista opcao de desligar ou modificador temporario, validar valor padrao, persistencia e acessibilidade da configuracao.
8. Rodar TypeScript, lint/testes direcionados, build aplicavel, `git diff --check` e SCC nos arquivos de runtime alterados; comparar com baseline do mesmo escopo.

### Criterios De Aceite Da Tolerancia Dependente Do Zoom

- A mesma distancia visual do ponteiro/playhead ate uma borda deve produzir a mesma decisao de snap nos niveis minimo, intermediario e maximo de zoom, independentemente da quantidade de tempo representada por essa distancia.
- Ao aproximar o zoom, a tolerancia convertida em tempo deve diminuir; ao afastar o zoom, deve aumentar.
- Uma posicao visual imediatamente dentro da tolerancia escolhida deve encaixar, e uma posicao imediatamente fora nao deve encaixar, tanto na borda esquerda quanto na direita.
- Nos extremos de zoom atualmente suportados pela timeline (`1x` e `100x`), a janela temporal calculada deve permanecer finita, positiva e sem tornar o snap imperceptivel ou excessivamente abrangente.
- Alterar o zoom sem alterar a distancia visual ate a borda nao deve mudar de forma perceptivel a sensacao de alcance do ima.
- O aceite do comportamento nao fixa o numero de pixels; esse valor devera ser definido e calibrado separadamente antes da implementacao.

## Riscos E Pendencias

- Decisao inferida recomendada - unidade: tolerancia visual constante em pixels de tela, convertida dinamicamente para tempo pelo `pixelsPerSecond` atual.
- Pendente - limiar/distancia: definir o valor exato em pixels da zona magnetica e se existe histerese diferente para entrar e sair do snap.
- Pendente - participantes: decidir se entram todos os `TimelineRegion`, apenas clipes de midia, cuts/change-sound, propriedades/efeitos, floating monitors, takes, regioes temporarias de preview e limites `0`/fim da timeline; decidir tambem se regioes ocultas, bloqueadas ou em outras lanes participam.
- Pendente - empate: definir prioridade para bordas equidistantes ou coincidentes, incluindo esquerda versus direita, lane/z-index, elemento selecionado e ordem temporal/estavel.
- Pendente - durante arraste: definir snap continuo enquanto move, somente no `mouseup`, ou combinacao com histerese; decidir se clique/arraste na regua, teclado e seek programatico tambem usam snap.
- Pendente - desligar: definir se o recurso e sempre ativo, possui configuracao persistente ou pode ser temporariamente ignorado por tecla modificadora.
- Pendente - playback: confirmar que snap manual nao afeta o avanco natural durante reproducao e definir o que ocorre quando o drag comeca enquanto o video toca.
- Risco: recalcular/alternar candidatos a cada `mousemove` pode causar tremor entre bordas proximas e aumentar seeks do decoder.
- Risco: a conversao de pixels para tempo deve considerar corretamente escala, scroll e gutter inicial; erro de coordenadas quebraria a consistencia visual especialmente nos extremos de zoom.
- Risco: takes usam composicao/EDL e a edicao de asset possui timeline propria; misturar dominios de tempo pode encaixar em instante incorreto.
- Risco: `Timeline.tsx`, `useTimelineInteraction.ts`, `constants.ts`, stores e tipos ja estao modificados no workspace por trabalho preexistente. Uma implementacao futura deve separar autoria e evitar sobrescrever alteracoes nao relacionadas.

## Proximo Teste Esperado

- Antes de codificar, definir o valor exato do limiar visual em pixels e obter as decisoes ainda abertas: participantes, desempate, comportamento durante arraste e mecanismo para desligar/ignorar.
- Depois, preparar uma matriz minima com duas regioes cujas quatro bordas permitam provar snap esquerdo/direito, candidato mais proximo, empate e ausencia de snap fora do limiar nos zooms minimo, intermediario e maximo.
