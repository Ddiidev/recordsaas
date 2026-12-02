# Electron deeplink - caminho gravavel de logs

Criado em: 2026-09-09
Atualizado em: 2026-09-09
Sessao/contexto: main-process-deeplink
Identidade da tarefa: corrigir falha do Electron apos login por deep link em `recordsaas`
Tipo de registro: planejamento-e-execucao
Estado: concluido

## Checkpoint De Retomada

- WIP vigente: este arquivo
- Repositorio/worktree, branch e superficie: `recordsaas`, `backup/pre-gitbutler-removal-20260825`, main process/logging
- Aprovacao inicial e escopo: aprovada pelo pedido explicito "faça a correção" em 2026-09-09; corrigir somente o destino dos logs.
- Ultima orientacao do usuario: corrigir o erro do deeplink.
- Item atual e proxima acao concreta: correção concluída; próximo teste funcional é repetir o login que retorna por `recordsaas://`.
- Decisao realmente pendente: nenhuma.
- Evidencias ainda validas e validacoes a refazer: stack trace aponta `getLogsDirectory`; `process.cwd()` resolve para `C:\\Windows\\System32` após o deep link.
- Baseline SCC preservado: snapshot localizado abaixo.

## Pedido Do Usuario

Pedido literal:
> ok, porém ta dando erro o deeplink, faça a correção

Classificacao:
- Pedido explicito: implementar a correção do erro de deep link.
- Restricoes explicitas: nenhuma.

## Analise E Evidencias

- `electron/main/lib/logging.ts` usa `process.cwd()` para logs em build não empacotada.
- O protocolo `recordsaas://` pode iniciar o processo a partir de `C:\\Windows\\System32`; a tentativa de criar `C:\\Windows\\System32\\logs` falha com `EPERM` antes do app processar o deep link.
- A causa confirmada é o uso de diretório de trabalho como diretório de dados graváveis.
- Alterações preexistentes e não relacionadas: arquivos de Speed Control e WIP existente foram preservados.

## Escopo

- Objetivo: iniciar o Electron por deep link sem falhar na inicialização de logs.
- Incluido: `electron/main/lib/logging.ts` e esta evidência.
- Fora de escopo: fluxo de autenticação, protocolo e alterações preexistentes.

## Plano De Execucao

- [x] P1 - Resolver logs em diretório gravável e estável do Electron.
  - Requisito coberto: deep link não pode depender do diretório de trabalho do processo.
  - Arquivos/componentes previstos: `electron/main/lib/logging.ts`.
  - Criterio de conclusao: nenhum caminho de logs deriva de `process.cwd()`.
  - Validacao/evidencia esperada: typecheck e Prettier passam; SCC localizado permanece proporcional.

## Aprovacao Inicial

- Estado: aprovado.
- Pergunta enviada: não aplicável; o usuário instruiu explicitamente a implementação.
- Resposta do usuario: "faça a correção".
- Data da resposta: 2026-09-09.
- Escopo autorizado: correção do erro de deep link causado pelos logs.

## Gate De Qualidade SCC

- Aplicabilidade: sim, alteração de código localizada.
- Estado: aprovado.
- Baseline atual pre-alteracao: `scc --format wide -u -a -m electron/main/lib/logging.ts` — TypeScript: 92 code, complexidade 3, ULOC 89, DRYness 0.82.
- Medicao final: `scc --format wide -u -a -m electron/main/lib/logging.ts` — TypeScript: 91 code, complexidade 3, ULOC 89, DRYness 0.82.
- Comparabilidade: integral.
- Delta e hotspots alterados: -1 linha de código; complexidade, ULOC e DRYness estáveis.
- Decisao e justificativa: Neutral; nenhuma refatoração necessária.

## Validacao

- Validacoes executadas e resultados: `npx prettier --check electron/main/lib/logging.ts`, `npx tsc --noEmit` e `git diff --check` passaram; SCC final registrado.
- Validacoes nao executadas e motivo: o login interativo/deep link não foi reexecutado nesta sessão.
- Evidencia funcional pendente: confirmar que o retorno pelo login abre o app e cria logs no diretório padrão do Electron.

## Execucao E Evidencias

- `getLogsDirectory()` agora usa `app.getPath('logs')`, API do Electron que resolve um diretório de logs gravável e independente de `cwd`.
- O erro `EPERM` ao tentar criar `C:\\Windows\\System32\\logs` deixa de ser possível por esse fluxo.
- Arquivo alterado: [logging.ts](../electron/main/lib/logging.ts).

## Review Final

- Aderência: corrige somente a dependência de `process.cwd()` que provocava a falha antes do processamento do deep link.
- Diff/arquivos fora do plano: nenhum; alterações preexistentes de Speed Control foram preservadas.
- Regressão e compatibilidade: Windows/Linux usam o diretório de logs dentro de dados do usuário; macOS mantém a convenção de logs do Electron.

## Proximo Teste Esperado

- Fazer login e aceitar a abertura no Electron; o app deve iniciar sem a janela `EPERM`.
