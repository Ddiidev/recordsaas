# Controle dinâmico de velocidade

Criado em: 2026-09-09
Atualizado em: 2026-09-09
Sessao/contexto: editor-speed
Identidade da tarefa: velocidade de regiões da timeline em `recordsaas`
Tipo de registro: planejamento-e-execucao
Estado: concluido

## Checkpoint De Retomada

- WIP vigente: este arquivo
- Repositorio/worktree, branch e superficie: `recordsaas`, `backup/pre-gitbutler-removal-20260825`, editor/timeline
- Aprovacao inicial e escopo: aprovada em 2026-09-09 para slider, entrada editável e snap; `0x` mantém a normalização existente para `1x` no preview/export.
- Ultima orientacao do usuario: espaçar `x`, usar input numérico com setas, scroll fino `0.1x` no input, scroll `1x` no slider e confirmar Apply to all.
- Item atual e proxima acao concreta: implementação concluída; hot reload permanece como validação visual do usuário.
- Decisao realmente pendente: nenhuma.
- Evidencias ainda validas e validacoes a refazer: há listas prefixadas em `RegionSettingsPanel.tsx` e `SpeedRegionBlock.tsx`; ambas já contêm alteração local preexistente que adiciona `1.1x`.
- Baseline SCC preservado: nao aplicavel — alteração localizada de UI.

## Card

Arquivo do card: nao aplicavel
Leitura integral confirmada: nao aplicavel; fonte: pedido do usuário

## Pedido Do Usuario

Pedido literal:
> Transforme o seletor de velocidade do componente speed dinâmico, sem valores prefixados. começando de 0 até 32x porém deve ser possível colocar 0,1 ou 3,3 e assim por diante. (Não faça build, deixe que o hotreload faça o resto)
>
> adicione um slide é melhor e uma caixa editável ao lado. adicione um imã nos pontos inteiros, ex: 0 .. 1 ... 2 ... 3 ... 4

Classificacao:
- Pedido explicito: slider 0–32x, entrada numérica editável e atração para inteiros; eliminar valores prefixados.
- Restricoes explicitas: não executar build; hot reload faz a validação visual.

## Analise E Evidencias

- Repositorio e worktree: `recordsaas/`, alteração local existente e não atribuída preservada nos dois pontos de UI.
- Estado atual observado: `SPEED_OPTIONS` lista valores fixos no painel da região e no menu contextual do bloco de velocidade.
- Evidencia: `src/components/editor/RegionSettingsPanel.tsx`; `src/components/editor/timeline/SpeedRegionBlock.tsx`.
- Inferencia: ambos os pontos devem compartilhar o mesmo intervalo e comportamento para não haver caminhos divergentes.
  - Motivo: os dois atualizam `SpeedRegion.speed`.
  - Risco da inferencia: `0x` não tem comportamento definido; consumidores atuais tratam velocidade não positiva como `1x`.

## Escopo

- Objetivo: permitir velocidade contínua de `0` a `32x`, com decimais editáveis e snap magnético nos inteiros.
- Incluido: painel lateral e menu contextual do bloco speed; limites e normalização de entrada.
- Fora de escopo: build, mudança de exportação/preview, commit/push.
- Premissas: slider em passos decimais; snap aplicado somente próximo de um inteiro para não impedir valores como `0.1` e `3.3`.

## Plano De Execucao

- [x] P1 - Substituir valores prefixados pelo controle contínuo no painel.
  - Requisito coberto: slider 0–32x e caixa numérica editável.
  - Arquivos/componentes previstos: `src/components/editor/RegionSettingsPanel.tsx`.
  - Criterio de conclusao: aceita decimal válido no intervalo e exibe a velocidade atual.
- [x] P2 - Aplicar o mesmo controle no menu do bloco de velocidade.
  - Requisito coberto: sem valores prefixados em qualquer acesso da região speed.
  - Arquivos/componentes previstos: `src/components/editor/timeline/SpeedRegionBlock.tsx`.
  - Criterio de conclusao: contexto atualiza velocidade contínua sem lista fixa.
- [x] P3 - Implementar snap magnético para inteiros sem apagar decimais intencionais.
  - Requisito coberto: `0`, `1`, `2` etc. atraem o ajuste; `0.1` e `3.3` permanecem possíveis.
  - Criterio de conclusao: a normalização é consistente nos dois controles.
- [x] P4 - Revisar o diff sem executar build.
  - Criterio de conclusao: `git diff --check` sem erros; hot reload delegado ao usuário conforme restrição.
- [x] P5 - Refinar os controles e confirmar a aplicação global.
  - Requisito coberto: espaçamento de `x`, setas nativas, scroll granular e popup de confirmação.
  - Arquivos/componentes: `SpeedControl.tsx`, `RegionSettingsPanel.tsx`, `timeline/SpeedRegionBlock.tsx`.
  - Critério de conclusão: slider responde em `1x`, input em `0.1x`, e os dois pontos de Apply to all exigem confirmação.

## Aprovacao Inicial

- Estado: aprovado
- Pergunta enviada: "O plano inicial está criado. Deseja iniciar a implementação?"
- Resposta do usuario: "sim"
- Data da resposta: 2026-09-09
- Escopo autorizado: slider 0–32x, entrada numérica editável e snap para inteiros; `0x` mantém a semântica atual.

## Decisoes E Ajustes Relevantes

- 2026-09-09: usuário confirmou que `0x` deve manter a semântica atual (`1x` no preview/export).
- 2026-09-09: scroll no slider ajusta `1x`; scroll e setas do input ajustam `0.1x`; confirmação nativa protege Apply to all.

## Execucao E Evidencias

- `SpeedControl` centraliza limite 0–32, passo 0.1, snap do slider em inteiros e entrada que aceita vírgula decimal.
- Painel e menu contextual deixaram de usar listas prefixadas.
- Input numérico reserva espaço entre o valor e `x`; scroll é granular por superfície.
- Apply to all no painel e no menu contextual só executa após confirmação.

## Gate De Qualidade SCC

- Aplicabilidade: nao — alteração localizada de UI sem nova complexidade estrutural.
- Estado: nao-aplicavel

## Review Final

- Aderencia ao pedido: slider 0–32x, entrada decimal e snap nos inteiros aplicados no painel e no menu contextual.
- Diff/arquivos fora do plano: nenhum; refinamento adiciona scroll por superfície e confirmação de Apply to all.
- Pendencias nao verificadas: comportamento visual/funcional no hot reload.

## Validacao

- Validacoes executadas e resultados: inspeção estática dos dois seletores e dos consumidores de `speed`; `git diff --check` sem erros.
- Validacoes nao executadas e motivo: build explicitamente proibido; hot reload é responsabilidade do usuário.

## Riscos E Pendencias

- `0x` é exibido no editor e convertido para `1x` no preview/export, conforme decisão explícita do usuário.

## Proximo Teste Esperado

- No hot reload: conferir snap próximo de `1x`, entrada `0,1` e `3,3`, e `0x` normalizado para `1x` no preview/export.
