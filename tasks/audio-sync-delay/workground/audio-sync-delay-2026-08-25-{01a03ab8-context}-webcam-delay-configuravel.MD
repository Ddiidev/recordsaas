# audio-sync-delay - Delay configuravel da webcam

Gerado em: 2026-08-25
Sessao/contexto: 01a03ab8
Tipo de registro: implementacao

Documento anterior: [audio-sync-delay-2026-08-24-{4f0c2843-context}-review-final-confirmacao.MD](audio-sync-delay-2026-08-24-%7B4f0c2843-context%7D-review-final-confirmacao.MD)

## Pedido Do Usuario

Pedidos literais relevantes:
> acredito que 200ms
>
> mas deixemos isso de modo que seja possível reverter ou configurar um delay, visto que na minha webcam nativa do windows esses delays não ocorriam

## Decisoes

- Webcam nativa continua com `0ms` por padrao.
- Perfil customizado pode definir `webcamSyncOffsetMs` para novas gravacoes.
- O editor permite alterar e resetar o valor por projeto.
- Valor positivo avanca a webcam; valor negativo atrasa a webcam.
- O ajuste manual soma ao offset automatico da origem de captura e precisa valer no preview, scrub, Take Mode e exportacao.
- O valor preferido pelo usuario para o fluxo Android/scrcpy/OBS e `200ms`, mas nenhum perfil existente sera alterado implicitamente.
- A medicao automatica de AAC/ADTS deve usar o timestamp final dos pacotes, pois a duracao estimada por bitrate gerou um offset falso de aproximadamente `1140ms` no projeto de referencia.

## Escopo

- [src/lib/recording-profiles.ts](../../../src/lib/recording-profiles.ts)
- [src/components/settings/RecordingProfilesTab.tsx](../../../src/components/settings/RecordingProfilesTab.tsx)
- [electron/main/features/recording-manager.ts](../../../electron/main/features/recording-manager.ts)
- [electron/main/state.ts](../../../electron/main/state.ts)
- [src/types/index.ts](../../../src/types/index.ts)
- [src/store/slices/projectSlice.ts](../../../src/store/slices/projectSlice.ts)
- [src/store/editorStore.ts](../../../src/store/editorStore.ts)
- [src/components/editor/sidepanel/CameraSettings.tsx](../../../src/components/editor/sidepanel/CameraSettings.tsx)
- [src/components/editor/Preview.tsx](../../../src/components/editor/Preview.tsx)
- [src/hooks/useExportProcess.ts](../../../src/hooks/useExportProcess.ts)
- [src/pages/RendererPage.tsx](../../../src/pages/RendererPage.tsx)
- [AGENTS.MD](../../../AGENTS.MD)

## Estado Inicial

- Branch: `main` acompanhando `origin/main`.
- Working tree ja continha alteracoes nao relacionadas, inclusive em alguns arquivos do escopo. Elas devem ser preservadas.
- SCC antes da mudanca, escopo inicial de 8 arquivos TypeScript: 12.321 linhas, 11.186 linhas de codigo, complexidade 2.156, ULOC 7.949, DRYness 0,65.

## Implementacao

- `RecordingProfile.webcamSyncOffsetMs` adicionado com compatibilidade para perfis antigos (`0ms`) e clamp `[-10000,10000]`.
- Tooltip de `Webcam sync` tornado neutro: descreve o ajuste de tempo e a direcao dos valores, sem presumir cadeia de captura ou tipo de webcam.
- Perfil nativo sempre usa `0ms`; perfil customizado permite valor exato em milissegundos.
- O valor do perfil e copiado para a sessao e para a metadata da nova gravacao.
- `ProjectState.webcamSyncOffsetMs` adicionado com carga, persistencia `.rsproj`, undo/redo, isolamento durante edicao de asset e restauracao do projeto principal.
- Camera Settings ganhou slider `[-2000,2000]`, passo `10ms`, direcao explicita e `Reset`.
- Valor positivo soma ao offset automatico somente para a webcam gravada em Preview, scrub, Take Mode, crop preview e Renderer/export.
- O probe de `.aac`/`.mp3` bruto agora percorre os pacotes com `-c copy -f null -progress pipe:1` e usa o ultimo `out_time_us`; MP4 continua usando a duracao do container.
- Contratos atualizados em [AGENTS.MD](../../../AGENTS.MD).
- Na sessao de desenvolvimento aberta, o perfil existente `Custom Profile` foi configurado em `200ms`; `Native Adaptive` permaneceu em `0ms`.

## Validacao

- FFmpeg real no AAC do projeto `DelayWebCam`: cabecalho estimado `25.86s`; timestamp final de pacotes `24.543492s`. O novo caminho usa `24.543492s`.
- ESLint focado nos 11 arquivos TypeScript alterados: limpo.
- ESLint focado em `RecordingProfilesTab.tsx` apos o ajuste do tooltip: limpo.
- `git diff --check`: limpo.
- TypeScript: nenhum erro nos arquivos deste escopo. A checagem global continua bloqueada por alteracoes anteriores: exports ausentes `listRecordingDrafts`/`openRecordingDraft` e prop ausente `onRecoverDraft`.
- Vite renderer: 1.894 modulos transformados e bundle concluido. Build do main bloqueado pelos mesmos exports anteriores de recording drafts.
- Runtime Electron, projeto `C:\Users\andre\OneDrive\Documentos\RecordSaaS\DelayWebCam`: Camera Settings exibiu `0ms`; slider aplicado ate `+210ms` respondeu no preview e mostrou a direcao correta; `Reset` restaurou `0ms`. O projeto nao foi salvo/modificado.
- Runtime Electron, Recording Profiles: campo `Webcam sync` exibido desabilitado em `0ms` no perfil nativo; perfil customizado aceitou e persistiu `200ms` apos `Done`.
- SCC depois, mesmo escopo de 8 arquivos: 12.505 linhas, 11.364 linhas de codigo, complexidade 2.168, ULOC 8.127, DRYness 0,65.
- SCC comparado ao baseline: complexidade `2156 -> 2168`; ULOC `7949 -> 8127`; DRYness `0,65 -> 0,65`. Crescimento proporcional ao novo contrato/UI; classificacao `Neutral`; sem refactor adicional.

## Commits Relacionados

`4d614e8` `wip: preserve local work before GitButler removal` na branch local `backup/pre-gitbutler-removal-20260825`.

- A antiga workspace virtual foi preservada na branch local `backup/gitbutler-workspace-20260825`, sem ser incorporada a `main`.
- A configuracao local, branches e registro global deste repositorio foram removidos do GitButler. Os demais projetos registrados foram preservados.

## Riscos E Pendencias

- Falta produzir uma nova gravacao fisica com o perfil scrcpy/OBS em `200ms`, conferir a fala e exportar o resultado final.
- A webcam nativa precisa de uma nova gravacao fisica para confirmar que o perfil nativo em `0ms` preserva o comportamento observado pelo usuario.
- O projeto de referencia antigo ainda contem o falso offset de audio salvo antes da correcao do probe; ele nao deve servir como validacao de uma nova gravacao sem limpar esse ajuste antigo.
- O checkpoint contem alteracoes de frentes distintas que ja estavam misturadas na arvore local. Para um commit isolado da sincronia, separar os hunks compartilhados antes de promover o checkpoint.
