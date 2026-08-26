# Webcam overlay - diagnostico de hwdownload, DPI e refresh misto

Gerado em: 2026-08-15
Sessao/contexto: 01a006c1-context
Tipo de registro: contexto

## Card

Arquivo do card: [retorno anterior sobre webcam travada](./webcam-overlay-flicker-2026-08-10-%7B019fec04-context%7D-qa-webcam-travada.MD)

Resumo:

- Analisar a falha de inicio da gravacao, a resolucao divergente mostrada no seletor e o flicker da webcam observado com monitores em `144,15 Hz` e `60 Hz`.
- Separar defeito do arquivo capturado, defeito do player e defeito da apresentacao GPU/monitor antes de alterar codigo.

## Pedido Do Usuario

Pedido literal:

> Pronto preciso que analise com mais detalhes ambas as imagens de erro: [Image 1] e [Image 2]

> Outra coisa no computador dele está dando flicks na reprodução da webcam, não tenho certeza se somente durante o player do editor.

> E ref. os Flicks segundo ele está funcionando normal quando ele mantém as duas telas em 60hz.

Classificacao:

- Pedido explicito: diagnostico detalhado das seis imagens e correlacao com o hardware/configuracao do RecordSaaS.
- Restricao explicita: nenhuma implementacao ou correcao foi solicitada nesta rodada.
- Ambiguidade relevante: `flicks` pode significar tearing, piscadas pretas, frames repetidos ou travamento; cada sintoma aponta para uma camada diferente.

## Evidencias Recebidas

- [Image 1 - inicio do erro FFmpeg](C:/Users/andre/AppData/Local/Temp/codex-clipboard-1f15ee6a-4d39-464c-bbcf-0eb82879ee55.png)
- [Image 2 - continuacao do erro FFmpeg](C:/Users/andre/AppData/Local/Temp/codex-clipboard-e4eaac7e-26fd-4759-a942-b2ced9d5efff.png)
- [Image 3 - seletor de displays](C:/Users/andre/AppData/Local/Temp/codex-clipboard-bef6d031-2727-4143-9f92-47a98eeca8be.png)
- [Image 4 - Display 1](C:/Users/andre/AppData/Local/Temp/codex-clipboard-575950f7-246d-4351-bfcb-820878341e71.png)
- [Image 5 - Display 2](C:/Users/andre/AppData/Local/Temp/codex-clipboard-7f4895c7-eb96-4bd5-8393-3370e26af340.png)
- [Image 6 - configuracao de performance](C:/Users/andre/AppData/Local/Temp/codex-clipboard-98f2f187-b611-4d0f-a605-f22b1d74badf.png)

## Interpretacao E Inferencias

- As Images 1 e 2 sao duas partes do mesmo stderr, nao duas falhas independentes.
- `stream 1:0` e a captura da tela no processo FFmpeg principal: no Windows, com webcam, o processo principal recebe microfone como input `0` e tela como input `1`; a webcam fica em outro processo.
- O frame da tela chega como `bgra` em memoria do sistema. O filtro seguinte e `hwdownload`, que aceita frame de hardware e o baixa para a RAM. Aplicar `hwdownload` a um frame que ja esta na RAM e invalido.
- O FFmpeg tenta inserir `auto_scale_0`, nao consegue converter software para um formato de hardware aceito por `hwdownload`, encerra o filtro com `-40`, e o `h264_nvenc` recebe EOF sem nenhum frame. O erro `-22` do NVENC e consequencia, nao causa primaria.
- O AAC mostrado em `Output #1, adts` chegou a inicializar. Isso e evidencia contra a mensagem generica de permissao exibida no rodape do dialogo.
- Caminho de codigo mais provavel: `gfxcapture` falha no probe e cai para `gdigrab`; `gdigrab` entrega `bgra` em software, mas o resolvedor atual devolve `hwdownload,format=bgra` tambem para esse backend.
- Confirmacao exata do backend requer o `recordsaas-main.log` do computador afetado, especialmente as linhas `[WindowsCapture]`, `Windows screen frame transfer` e `Starting actual recording with args`.
- A Image 4 mostra o Display 1 em `1920x1080, 144,15 Hz`; a Image 5 mostra o Display 2 em `1920x1080, 60 Hz`. O relato textual inverteu as taxas.
- `1536x864` e `1920x1080 / 1,25`. O seletor usa `display.bounds`, expresso em DIP pelo Electron, portanto o Display 1 esta quase certamente com escala do Windows em `125%`. A taxa de atualizacao nao produz essa resolucao logica.
- A captura Windows converte os bounds para pixels fisicos com `screen.dipToScreenRect`; o rotulo `1536x864` nao prova que o video e capturado nessa resolucao.
- Para o flicker do player, a suspeita de codigo mais forte e a combinacao de `disable-gpu-vsync` global, `force_high_performance_gpu` habilitado, painel interno ligado a Intel, monitor externo ligado a RTX e refresh misto `144,15/60`.
- O Chromium define `disable-gpu-vsync` como apresentacao sem sincronizacao com vblank e documenta tearing visual. O player tambem redesenha o canvas em todo `requestAnimationFrame` quando a webcam esta visivel, mesmo sem novo frame da tela.
- O teste `60/60` sustenta problema de apresentacao/composicao, mas nao elimina captura da webcam sem comparar o arquivo bruto.
- O switch chamado `Hardware Acceleration` nao desabilita aceleracao quando desligado; ele apenas deixa de forcar a GPU discreta. O seletor `Video Encoder` controla o FFmpeg separadamente.
- `Export RAM Budget` afeta exportacao. Nao explica falha no inicio da gravacao nem flicker do player.

## Implementacao Ou Alteracao

- O que foi feito: analise estatica do pipeline e reproducao focal da negociacao de formatos.
- Por que foi feito: identificar causa primaria antes de sugerir alteracao de filtro ou GPU.
- Onde foi analisado:
  - [windows-screen-capture.ts](../../../electron/main/features/windows-screen-capture.ts)
  - [recording-manager.ts](../../../electron/main/features/recording-manager.ts)
  - [screen-encoder.ts](../../../electron/main/features/screen-encoder.ts)
  - [desktop.ts](../../../electron/main/ipc/handlers/desktop.ts)
  - [index.ts](../../../electron/main/index.ts)
  - [PerformanceTab.tsx](../../../src/components/settings/PerformanceTab.tsx)
  - [Preview.tsx](../../../src/components/editor/Preview.tsx)
- O que nao foi feito: nenhuma alteracao de codigo, configuracao, build, commit ou push.

## Commits Relacionados Ao Card

Repositorio: `E:\GitHub\recordsaas-solutions\recordsaas`

- Branch: `main`
- Base/destino: `origin/main`
- Commits:
  - `02e99da` - `FIX: Al branch 1 (#29)` - 2026-08-12 - contem o resolvedor atual de transferencia `gfxcapture`/encoder e o player atual; presente em `v2.7.2`, `v2.7.3` e `v2.7.4`.
  - `6d6c080` - `fix: stabilize adaptive screen and system audio recording` - 2026-06-19 - introduziu a rota `gfxcapture` com fallback e `hwdownload`.
  - `3b0e780` - `feat: save and import projects using .rsproj extension (#10)` - 2026-02-26 - introduziu `disable-gpu-vsync` global.
  - `a2142d5` - `perf: optimize video rendering pipeline - 2x faster on CPU, ~1.7x on GPU (#3)` - 2026-02-22 - introduziu `force_high_performance_gpu` configuravel.
- Commit novo: nenhum; somente analise.
- Push/PR: nao realizado.

## Validacao

- As seis imagens foram correlacionadas com a arvore atual e o fluxo Windows com webcam separada.
- O FFmpeg empacotado, `8.1.1`, reproduziu localmente com input software `bgra` e filtro `hwdownload,format=bgra` a mesma sequencia decisiva: `auto_scale_0` -> `Impossible to convert` -> `-40` -> `Could not open encoder before EOF` -> `-22`.
- A documentacao oficial do Electron confirma `Display.bounds` em DIP e `scaleFactor` separado: [Display Object](https://www.electronjs.org/docs/latest/api/structures/display).
- O codigo-fonte oficial do Chromium define `disable-gpu-vsync` como apresentacao sem sincronizacao com vblank: [gl_switches.cc](https://chromium.googlesource.com/chromium/+/refs/heads/trunk/ui/gl/gl_switches.cc).
- Nao validado: backend efetivo no computador afetado, estado do arquivo bruto da webcam, exportacao, comportamento visual em cada monitor e estado de VRR/DRR.
- SCC/build/testes do projeto nao executados: nenhuma alteracao de codigo foi feita.

## Riscos E Pendencias

- Sem o log completo, `gdigrab` e a rota mais forte sustentada pelo formato `bgra` e pelo defeito do resolvedor, mas o backend efetivo ainda nao esta confirmado.
- Sem o MP4 bruto, nao e possivel afirmar se o flicker nasce na captura, no decoder/player, no canvas ou na apresentacao DWM/GPU.
- Desligar o switch superior da Image 6 muda a preferencia de GPU somente apos reiniciar o app; nao altera automaticamente o encoder FFmpeg.

## Proximo Teste Esperado

- Enviar o `recordsaas-main.log` completo da tentativa e a pasta parcial `C:\Users\Ewerton\.recordsaas\recording-2026-08-14_20-01-53-817`.
- Reproduzir o `*-webcam.mp4` bruto no VLC e comparar com player e exportacao do mesmo trecho.
- A/B controlado, uma variavel por vez: `144,15/60`, `120/60`, `60/60`; janela do editor em cada display; `Force high-performance GPU` ligado/desligado com reinicio.
- Confirmar em `Sistema > Tela` a escala de cada monitor e se VRR/DRR esta apenas suportado ou realmente habilitado.
