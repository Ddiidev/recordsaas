# screen-webcam-parity - opacidade da borda da tela principal

Gerado em: 2026-08-13
Sessao/contexto: 019ffb3d
Tipo de registro: alteracao

## Card

Arquivo do card: nao fornecido.
Resumo:
- Paridade progressiva entre configuracoes da tela principal e da webcam.
- Entrega desta alteracao: opacidade da borda da tela principal.

## Pedido Do Usuario

Pedido literal:
> Hoje as bordas da tela principal nao estao com as mesmas configuracoes possiveis que as bordas da webcam. Eu quero que replique o que tem na webcam para a tela principal.

> Quero que todos tenham as mesmas configuracoes, sempre a mais; nunca iguale o outro para menos. Sempre adicione novas features: se um tem, voce adiciona ao outro que nao tem, e assim por diante, ate chegar a todos estarem no mesmo caminho, com as mesmas funcionalidades. E isso eu falo para a tela principal, nao so para bordas, mas para o geral.

> Um dos pontos especificos e que, hoje, nao tem bordas com opacidade na tela principal. Ja na webcam tem bordas e voce consegue mover a opacidade entre elas. E isso que eu preciso hoje.

Classificacao:
- Pedido explicito: adicionar o controle de opacidade da borda da tela principal, com a mesma capacidade da webcam.
- Restricoes explicitas: preservar e expandir funcionalidades; nao reduzir capacidades existentes.

## Interpretacao E Inferencias

- Inferencia operacional: o pedido amplo de paridade precisa de um inventario separado; esta alteracao entrega o ponto imediato indicado pelo usuario.
- Motivo: `FrameEffectsSettings` ja armazena a borda como RGBA e a renderizacao ja usa essa cor; faltava a interface de opacidade.
- Risco da inferencia: outras diferencas entre tela e webcam ainda nao foram inventariadas nesta alteracao.

## Implementacao Ou Alteracao

- O que foi feito: adicionado slider de opacidade em Border da tela principal e preservacao do alfa ao trocar a cor.
- Por que foi feito: equiparar a configuracao de cor/opacidade da borda da tela principal a capacidade ja exposta na webcam.
- Onde foi feito: [FrameEffectsSettings.tsx](../../../src/components/editor/sidepanel/FrameEffectsSettings.tsx) e [constants.ts](../../../src/lib/constants.ts).
- O que nao foi feito: inventario e expansao das demais configuracoes de tela/webcam.

## Analise De Paridade Posterior

- Controles visuais compartilhados confirmados: largura, cor, opacidade e raio de borda; blur, offsets, cor e opacidade de sombra. A opacidade de borda foi a unica lacuna nesses controles equivalentes.
- Lacuna restante na borda: a webcam tem `border: boolean`; a tela principal oculta a borda com `borderWidth: 0`, sem toggle explicito que preserve a espessura configurada.
- Recursos exclusivos da webcam: forma (`circle`, `square`, `rectangle`, `phone`), flip horizontal, tamanho normal/zoom, escala no zoom, posicao inteligente, posicao sobreposta, recorte, visibilidade e layout com a tela. Alguns descrevem uma camada sobreposta ou a relacao entre fontes, nao um estilo transferivel da tela principal.
- Recursos exclusivos da tela principal: background, padding e aspecto do canvas. Eles pertencem ao quadro de composicao e nao a uma camada de video individual.
- Conclusao: ha paridade de efeitos de borda/sombra apos esta entrega, exceto pelo toggle explicito de borda. A solicitacao ampla exige decidir quais recursos de fonte individual tambem devem existir para tela (flip e crop sao candidatos tecnicamente viaveis; forma, placement, visibilidade e layout nao sao equivalentes diretos).

## Commits Relacionados Ao Card

Nenhum commit relacionado encontrado ate este ponto.
Motivo: trabalho ainda nao commitado.

## Validacao

- Validacoes feitas: `npx prettier --write src/components/editor/sidepanel/FrameEffectsSettings.tsx`; `npx eslint src/components/editor/sidepanel/FrameEffectsSettings.tsx src/lib/constants.ts`; `npx tsc --noEmit`; `git diff --check`.
- Validacoes nao feitas: interacao visual no editor Electron e exportacao de um video real.
- Motivo das validacoes nao feitas: a superficie Electron nao foi aberta nesta sessao.

## Riscos E Pendencias

- Confirmar no editor que 0%, valores intermediarios e 100% atualizam a borda no preview e na exportacao.
- Levantar as demais funcionalidades divergentes entre tela principal e webcam sem reduzir capacidades.
- Definir o contrato da proxima etapa para `border` explicito, flip e crop da tela, incluindo compatibilidade de `.rsproj`, preview e exportacao.

## Proximo Teste Esperado

- Abrir Effects > Border, alterar Color e Opacity, salvar/reabrir o projeto e exportar um trecho curto.
