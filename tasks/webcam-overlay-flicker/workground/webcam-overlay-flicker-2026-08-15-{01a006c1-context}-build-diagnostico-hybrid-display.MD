# Webcam overlay - build diagnostico para display hibrido

Gerado em: 2026-08-15
Sessao/contexto: 01a006c1-context
Tipo de registro: implementacao, validacao e build de teste

## Card

Contexto anterior: [diagnostico de hwdownload, DPI e refresh misto](./webcam-overlay-flicker-2026-08-15-%7B01a006c1-context%7D-diagnostico-hwdownload-dpi-refresh.MD)

Resumo:

- Corrigir imediatamente a falha confirmada de negociacao de frames `gdigrab -> hwdownload`.
- Produzir uma versao Windows x64 especifica para reproduzir a gravacao e o flicker no computador afetado.
- Centralizar todos os logs gerenciados pelo RecordSaaS em uma unica pasta `logs` ao lado do executavel.

## Pedido Do Usuario

Pedido literal:

> Pronto, quer construir uma versão especifica para esse teste?

> Eu envio essa versão corrigida ou com novos logs para o cliente e quando der o erro ele me envia os arquivos de logs.

> E não deixe os logs espalhados, mantenha-os em um só lugar, na pasta do executável para ficar fácil de copiar. em uma pasta chamada logs!

> Se tiver algum tipo de correção que der para fazer logo, faça.

Classificacao:

- Pedido explicito: implementar correcoes de baixo risco, aumentar a instrumentacao e entregar um build reproduzivel ao cliente.
- Restricao explicita: logs em `<pasta do executavel>\logs`, sem arquivos de log espalhados pelo `cwd` ou `userData`.
- Decisao inferida: entregar ZIP portatil, para garantir que a pasta do executavel seja gravavel e possa ser copiada integralmente.
- Decisao de isolamento: gerar o pacote a partir do `HEAD` e aplicar somente os oito arquivos deste diagnostico; alteracoes nao relacionadas ja existentes no workspace nao entram no ZIP.

Retorno de QA em 2026-08-15:

> essa versão compactada está assim.

- Evidencia: [dialogo Dependency Missing](C:/Users/andre/AppData/Local/Temp/codex-clipboard-ad940ed3-021d-4384-a8c5-948446e3a9d8.png).
- O log do proprio ZIP `r1` confirmou `Cannot find module 'bindings'` ao carregar `global-mouse-events`.
- O `r1` continha os arquivos `.node`, mas o build isolado usou `node_modules` por junction. O coletor do `electron-builder` emitiu erros de arvore `extraneous/missing` e omitiu `bindings` e `file-uri-to-path` do ASAR.
- Correcao do processo: arvore completa instalada no staging por `npm ci --ignore-scripts`; addons nativos previamente recompilados e validados no ABI `146` do Electron `42.3.0`; empacotamento executado com `npmRebuild=false`.
- O artefato `r1` foi classificado como defeituoso e substituido pelo `r2`.

## Interpretacao E Inferencias

- `gdigrab` entrega frames `bgra` em memoria do sistema. Essa rota agora usa transferencia `software`, sem `hwdownload`.
- `gfxcapture` continua usando transferencia direta para NVENC/AMF/QSV quando o probe passa e `hwdownload,format=bgra` apenas como fallback de frames D3D11.
- Os filtros sao copiados antes de adicionar `scale`, impedindo que uma tentativa de gravacao altere o array reutilizado por tentativas posteriores.
- O switch global `disable-gpu-vsync` foi removido. Isso atua diretamente na principal hipotese de flicker com composicao entre `144,15 Hz` e `60 Hz`.
- O seletor de display passa a mostrar dimensoes fisicas e refresh, por exemplo `Display 1 (1920x1080, 144.15 Hz)`, sem confundir DIP `1536x864` com resolucao real.
- O switch existente de preferencia pela GPU de alto desempenho foi preservado; ele sera registrado nos logs para o teste A/B.
- O log principal registra build ID, sistema, Electron/Chromium, monitores, bounds DIP/fisicos, escala, Hz, GPUs, GPU ativa, backend de captura, filtros, encoder, geometria e comando FFmpeg.
- As mensagens de erro de inicio mostram o caminho exato de `recordsaas-main.log` e nao sugerem genericamente permissao quando o erro veio do pipeline FFmpeg.

## Implementacao Ou Alteracao

- [logging.ts](../../../electron/main/lib/logging.ts)
  - Define o build `hybrid-display-2026-08-15-r2`.
  - Centraliza logs em `<pasta do executavel>\logs` no app empacotado.
  - Registra diagnostico de runtime, displays e GPU.
- [export-experiment-log.ts](../../../electron/main/lib/export-experiment-log.ts)
  - Move `export-performance.jsonl` para `logs\export-experiment`.
  - Preserva o historico entre inicializacoes.
- [index.ts](../../../electron/main/index.ts)
  - Remove `disable-gpu-vsync` global.
  - Inicia a coleta de diagnostico depois de `app.whenReady()`.
- [windows-screen-capture.ts](../../../electron/main/features/windows-screen-capture.ts)
  - Adiciona transferencia `software` para `gdigrab`.
  - Registra disponibilidade/probe/selecao de `gfxcapture`, `HMONITOR`, fallback e transferencia de frames.
- [recording-manager.ts](../../../electron/main/features/recording-manager.ts)
  - Copia filtros antes de compor `-vf`.
  - Registra display, DPI/Hz, geometria, backend, filtros e encoder usados.
  - Inclui o caminho do log nos erros de inicializacao.
- [mouse-tracker.ts](../../../electron/main/features/mouse-tracker.ts)
  - Inclui o caminho exato do log nos dialogos de dependencia nativa ausente.
- [desktop.ts](../../../electron/main/ipc/handlers/desktop.ts)
  - Mostra resolucao fisica e refresh no seletor de displays.
- [analyze-export-benchmark.mjs](../../../scripts/analyze-export-benchmark.mjs)
  - Atualiza o caminho padrao para `logs\recordsaas-main.log`.

## Pacote De Teste

- Base limpa: `b4bfec213260cb2e4dcc4797271edbe01ab7b740` em `main`.
- Dependencias empacotadas:
  - FFmpeg `8.1.1` validado por `npm run setup:binaries`.
  - Helper de audio Windows validado por `--version` e reutilizado da base limpa.
  - `global-mouse-events -> bindings -> file-uri-to-path` validado por `npm ls`.
  - `global-mouse-events` e `node-win-cursor` carregados diretamente no ABI `146` do Electron `42.3.0`.
- Artefato valido: [RecordSaaS-hybrid-display-2026-08-15-r2-win-x64.zip](../../../dist/diagnostic/RecordSaaS-hybrid-display-2026-08-15-r2-win-x64.zip)
- Tamanho: `394545790` bytes.
- SHA-256: `0B0780AF3731ED17E736E74BEA5AD26E05BA1B33C2FA72A3E50836FCBB568475`.
- Conteudo do ZIP conferido: executavel, ASAR, FFmpeg, helper de audio e addons nativos presentes; nenhuma entrada `logs/` preexistente.

## Commits Relacionados Ao Card

Repositorio: `E:\GitHub\recordsaas-solutions\recordsaas`

- Branch: `main`.
- Estado inicial/final da branch: `main...origin/main [ahead 2]`.
- Commit base do build: `b4bfec213260cb2e4dcc4797271edbe01ab7b740`.
- Commit novo: nenhum; alteracoes mantidas no worktree para revisao.
- Push/PR: nao realizado.
- Alteracoes nao relacionadas do usuario foram preservadas e excluidas do pacote por build isolado.

## Validacao

- `npx tsc --noEmit --pretty false`: passou.
- ESLint focado nos sete arquivos TypeScript alterados: passou.
- Prettier focado nos oito arquivos: passou.
- `npm run verify:export-startup`: passou.
- `npm run build`: passou no workspace.
- Build isolado a partir de `git archive HEAD` com somente o patch diagnostico: passou.
- `npm run setup:binaries` no staging: FFmpeg e helper Windows validados.
- `npx electron-builder --win dir --publish never --config.npmRebuild=false`: passou; `win-unpacked` Windows x64 gerado a partir da arvore limpa.
- Inspecao do ASAR empacotado:
  - build ID `hybrid-display-2026-08-15-r2` presente;
  - log centralizado presente;
  - transferencia `software-input` presente;
  - `appendSwitch('disable-gpu-vsync')` ausente.
  - `global-mouse-events`, `bindings`, `file-uri-to-path`, `node-win-cursor` e os dois `.node` presentes.
- Smoke test do executavel empacotado:
  - criou `logs\recordsaas-main.log` ao lado do executavel;
  - registrou runtime, displays, GPU e `disableGpuVsync:false`;
  - registrou `WinCursorManager Initialized successfully` e `Successfully loaded global-mouse-events`;
  - nao registrou `Cannot find module`.
  - todos os seis processos iniciados pelo teste foram encerrados; nenhum processo residual.
- Validacao do ZIP final: o `r2` foi compactado, extraido em uma nova pasta e aberto novamente; MouseTracker e WinCursor carregaram sem o dialogo `Dependency Missing`.
- FFmpeg focal: input software `bgra` sem `hwdownload` encerrou com codigo `0`; a rota antiga com `hwdownload` havia reproduzido o erro `auto_scale_0 -> -40 -> -22`.
- `git diff --check`: passou; somente avisos de futura conversao LF/CRLF do worktree.
- SCC result:
  - Scope: oito arquivos alterados.
  - Baseline: `5607` linhas, `4893` linhas de codigo, complexidade `997`, ULOC `3538`, DRYness `0.63`.
  - Atual: `5784` linhas, `5060` linhas de codigo, complexidade `1005`, ULOC `3647`, DRYness `0.63`.
  - Complexity: aumento de `8`, proporcional aos novos guards e instrumentacao.
  - ULOC/DRYness: crescimento proporcional; DRYness estavel.
  - Classification: Neutral.
  - Action: sem refactor adicional necessario para este build diagnostico.

## Riscos E Pendencias

- O hardware exato do cliente, o refresh misto `144,15/60`, a escala `125%`, a Brio 500 e a rota real `gfxcapture/gdigrab` ainda nao foram executados localmente.
- O build corrige a causa confirmada da falha quando houver fallback para `gdigrab`; outras falhas de driver/captura continuarao registradas no log.
- A remocao de `disable-gpu-vsync` e uma correcao plausivel para flicker/tearing, mas a confirmacao visual depende do computador afetado.
- A versao de produto continua `2.0.2`; o identificador inequivoco deste pacote e `diagnosticBuild=hybrid-display-2026-08-15-r2` no log.
- Como os logs ficam ao lado do executavel, o ZIP deve ser extraido para uma pasta gravavel. Nao executar diretamente dentro do ZIP nem copiar apenas o `.exe`.

## Proximo Teste Esperado

1. Fechar qualquer RecordSaaS ja aberto.
2. Extrair o ZIP inteiro para uma pasta comum, mantendo todos os arquivos juntos.
3. Executar `RecordSaaS.exe` dentro de `RecordSaaS-hybrid-display-2026-08-15-r2`.
4. Testar gravacao de tela + Brio 500 em `144,15/60` e depois em `60/60`.
5. Se houver erro ou flicker, fechar o app e compactar a pasta inteira `logs` criada ao lado do executavel.
6. Para flicker, enviar tambem o `*-webcam.mp4` bruto da sessao ou a pasta parcial `.recordsaas`, porque o log sozinho nao prova se o defeito esta no arquivo ou somente no player.
