# temporal-properties - paridade exata com os paineis padrao

Gerado em: 2026-08-14  
Sessao/contexto: 019ffdd7  
Tipo de registro: retorno de QA  
Registro anterior: [temporal-properties-2026-08-14-{019ffdd7}-qa-layout-drag-preview.MD](temporal-properties-2026-08-14-{019ffdd7}-qa-layout-drag-preview.MD)

## Pedido Do Usuario

> As configuraçõe não estão iguais e não consigo colocar a webcam como overlay.

> O layout não ta igual, ajuste!

> Na timeline, quando eu seguro algo e vou arrastar para outra lane, ele não aparece na outra lane enquanto estou segurando o elemento. Porém quando eu solto na outra lane, ai aparece corretamente.

Evidencia: [Gravação de Tela 2026-08-14 175726.mp4](C:/Users/andre/Videos/Gravações%20de%20Tela/Gravação%20de%20Tela%202026-08-14%20175726.mp4).

## Decisao

- O conteudo temporal da Webcam reutilizara o mesmo componente controlado da Camera Settings; nao havera uma segunda implementacao de cards, grades, sliders ou switches.
- A Tela principal reutilizara as secoes padrao de Background e Frame Effects. Take Mode fica fora por nao ser propriedade visual temporaria.
- `background` passa a integrar o snapshot temporal da Tela principal e alterna no meio da transicao, como as demais propriedades discretas.
- A previa de arraste entre lanes continua como parte deste retorno de QA e sera validada junto da interface.

## Implementacao

- [src/components/editor/sidepanel/CameraSettings.tsx](../../../src/components/editor/sidepanel/CameraSettings.tsx) agora expoe `CameraSettingsControls`; a Camera Settings normal e o Temporal Properties usam o mesmo JSX de Visibility, Layout, Style, Placement, Crop e Effects.
- [src/components/editor/RegionSettingsPanel.tsx](../../../src/components/editor/RegionSettingsPanel.tsx) delega a Webcam temporal ao componente compartilhado. Overlay chama a mesma atualizacao de layout do painel normal; Position e Shape voltam a ser grade/cards, nao selects.
- [src/components/editor/sidepanel/BackgroundSettings.tsx](../../../src/components/editor/sidepanel/BackgroundSettings.tsx) e [src/components/editor/sidepanel/FrameEffectsSettings.tsx](../../../src/components/editor/sidepanel/FrameEffectsSettings.tsx) aceitam estado controlado e sao reutilizados pela Tela principal temporal.
- [src/types/index.ts](../../../src/types/index.ts) e [src/lib/temporal-properties.ts](../../../src/lib/temporal-properties.ts) incluem `background` no snapshot da Tela principal, mantendo compatibilidade com regioes antigas sem esse campo.
- [src/components/editor/Preview.tsx](../../../src/components/editor/Preview.tsx), [src/pages/RendererPage.tsx](../../../src/pages/RendererPage.tsx) e [src/lib/renderer.ts](../../../src/lib/renderer.ts) pre-carregam os backgrounds base e temporarios por URL para Preview e export usarem a imagem/wallpaper correto durante a regiao.
- [src/components/editor/Timeline.tsx](../../../src/components/editor/Timeline.tsx) ja renderiza `TemporalPropertiesRegionBlock` na lane de destino enquanto o bloco esta sendo arrastado; esse caminho foi preservado.

## Validacao

- `npx tsc --noEmit`: passou.
- `node --test src/lib/temporal-properties.test.ts`: 4/4 passaram, incluindo a troca discreta de Background no meio da transicao.
- ESLint focado nos arquivos de painel, renderer, preview, tipos e testes: passou, zero warnings.
- Prettier focado: passou.
- `npm run build`: passou; renderer, main e preloads gerados.
- `git diff --check`: passou.
- SCC result:
  - Scope: 9 arquivos de painel, Preview e renderer.
  - Baseline: nenhum snapshot equivalente deste retorno.
  - Complexity: 1228; ULOC: 5817; DRYness: 0.64.
  - Classification: Neutral.
  - Action: o painel duplicado da Webcam foi removido; no refactor adicional necessario.

## Riscos E Pendencias

- A instancia Electron aberta foi iniciada antes do build final. Reabrir a instancia e confirmar visualmente a paridade, Overlay e a previa enquanto o bloco cruza outra lane.
- Nenhum commit foi criado neste retorno.
