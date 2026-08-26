# temporal-properties - QA de layout e preview entre lanes

Gerado em: 2026-08-14
Sessao/contexto: 019ffdd7
Tipo de registro: retorno de QA
Registro anterior: [temporal-properties-2026-08-14-{019ffdd7}-webcam-main-screen-v1.MD](temporal-properties-2026-08-14-{019ffdd7}-webcam-main-screen-v1.MD)

## Card

Arquivo do card: nao fornecido.

## Pedido Do Usuario

> As configuraçõe não estão iguais e não consigo colocar a webcam como overlay.

> O layout não ta igual, ajuste!

> Na timeline, quando eu seguro algo e vou arrastar para outra lane, ele não aparece na outra lane enquanto estou segurando o elemento. Porém quando eu solto na outra lane, ai aparece corretamente.

## Decisao

- `Temporal Properties` da Webcam passa a salvar e aplicar `webcamLayout` temporariamente: `overlay | side-by-side`, lado e proporcao do split.
- Os controles de Layout e Placement seguem a mesma semantica da Camera Settings, incluindo `Size (Zoomed)`, `Scale on Zoom` e `Smart Position` para overlay.
- O preview de movimento renderiza `temporal-properties` na lane sob o cursor antes do mouseup.
- Regioes criadas antes deste ajuste mantem o layout-base ate serem atualizadas, sem quebrar preview ou exportacao.

## Implementacao

- [src/types/index.ts](../../../src/types/index.ts)
- [src/lib/temporal-properties.ts](../../../src/lib/temporal-properties.ts)
- [src/lib/renderer.ts](../../../src/lib/renderer.ts)
- [src/store/slices/timelineSlice.ts](../../../src/store/slices/timelineSlice.ts)
- [src/store/slices/projectSlice.ts](../../../src/store/slices/projectSlice.ts)
- [src/components/editor/RegionSettingsPanel.tsx](../../../src/components/editor/RegionSettingsPanel.tsx)
- [src/components/editor/Timeline.tsx](../../../src/components/editor/Timeline.tsx)
- [AGENTS.MD](../../../AGENTS.MD)

- `TemporalWebcamProperties` agora inclui snapshot de `layout`, `sizeOnZoom`, `scaleOnZoom` e `smartPosition`.
- O painel Webcam ganhou `Layout` com cards `Overlay` e `Side by side`, lado e split; Placement mostra os controles de overlay somente quando aplicaveis.
- O renderer interpola os retangulos entre os dois layouts durante a entrada/saida, mantendo um unico desenho da Webcam e retornando ao layout-base fora da regiao.
- Importacao de projeto normaliza o `layout` de regioes antigas; preview e painel usam a configuracao-base como fallback para campos antigos ausentes.
- A renderizacao da previa de movimento recebeu o bloco `TemporalPropertiesRegionBlock` na lane de destino.

## Validacao

- `node --test src/lib/temporal-properties.test.ts`: 4/4 passaram, incluindo snapshot e troca de layout no meio da transicao.
- `npx tsc --noEmit`: passou.
- ESLint focado nos arquivos alterados: passou, zero warnings.
- `npm run build`: passou; renderer, main e preloads gerados.
- `git diff --check`: passou; somente avisos esperados de LF/CRLF.
- SCC result:
  - Scope: 7 arquivos do Temporal Properties e timeline.
  - Baseline: nenhum snapshot separado deste retorno de QA.
  - Complexity: 1496; ULOC: 5868; DRYness: 0.64.
  - Classification: Neutral.
  - Action: no refactor needed.

## Riscos E Pendencias

- Confirmar na janela Electron o modo Overlay dentro da regiao e a previa ao cruzar uma lane; a compilacao e os fluxos tipados passaram, mas a interacao manual deste retorno de QA nao foi executada.
