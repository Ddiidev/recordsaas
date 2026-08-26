# audio-sync-delay - fallback de preview para OBS Virtual Camera

Gerado em: 2026-08-26
Sessao/contexto: 01a03ab8-context
Tipo de registro: retorno-qa

## Card

Arquivo anterior: [webcam delay configuravel](audio-sync-delay-2026-08-25-{01a03ab8-context}-webcam-delay-configuravel.MD)

Resumo:
- Corrigir preview vazio da `OBS Virtual Camera` no Recorder sem alterar a captura de gravacao existente.

## Pedido Do Usuario

Pedido literal:
> Nao esta mostrando mais a webcam? usei a webcam do OBS virtual e nao funciona. mas no OBS aparece normal.

Classificacao:
- Pedido explicito: corrigir a exibicao da webcam virtual no Recorder.
- Restricoes explicitas: nenhuma.

## Interpretacao E Inferencias

- A `OBS Virtual Camera` funciona no DirectShow/FFmpeg do RecordSaaS: 1280x720, 30 fps, NV12, com frames recebidos.
- O Chromium do Electron falha com `NotReadableError: Could not start video source`; portanto a gravacao FFmpeg nao deve ser alterada.

## Implementacao Ou Alteracao

- Serializada a abertura de `getUserMedia` e adiada ate a lista de dispositivos concluir em [RecorderPage.tsx](../../../src/pages/RecorderPage.tsx).
- Quando o Chromium recusa a webcam no Windows, o Recorder mantem um unico processo FFmpeg DirectShow e encaminha JPEGs a 15 fps ao renderer por IPC. O primeiro fallback de 2 fps por processo foi substituido porque mostrava imagens travadas.
- Adicionado IPC limitado a uma camera Windows selecionada em [desktop.ts](../../../electron/main/ipc/handlers/desktop.ts), registrado em [index.ts](../../../electron/main/ipc/index.ts) e exposto por [preload.ts](../../../electron/preload.ts).
- A captura de gravacao continua usando o pipeline FFmpeg existente em [recording-manager.ts](../../../electron/main/features/recording-manager.ts).

## Commits Relacionados Ao Card

Nenhum commit relacionado criado neste retorno.
Motivo: alteracoes ainda locais na branch `backup/pre-gitbutler-removal-20260825`.

## Validacao

- FFmpeg abriu `OBS Virtual Camera` com 1280x720/30 fps e recebeu 61 frames em 2 segundos.
- O comando do fallback gerou JPEG valido da mesma camera.
- ESLint focado: passou.
- `npx tsc --noEmit`: passou.
- SCC nos quatro arquivos do fallback: complexidade 256, ULOC 1.521, DRYness 0,70; sem baseline desta correcao.
- Electron iniciou o fallback continuo: um unico `ffmpeg.exe` filho do processo principal permaneceu ativo apos o `NotReadableError`; nao houve novo erro de IPC.
- Ainda falta validar visualmente a fluidez no Electron.

## Riscos E Pendencias

- O fallback transmite JPEG em 15 fps e reduz a imagem para 640 px de largura; ele e restrito ao erro do Chromium e nao afeta webcams que abrem normalmente.

## Proximo Teste Esperado

- Com a OBS Virtual Camera ativa, abrir o Recorder, selecionar `OBS Virtual Camera` e confirmar imagem em movimento antes de iniciar uma gravacao curta.
