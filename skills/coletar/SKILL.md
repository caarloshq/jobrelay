---
name: coletar
description: Buscar, avaliar e preparar vagas para a fila do JobRelay, sem preencher ou enviar candidaturas.
---

# Buscar e preparar vagas

Siga o [fluxo único](../../docs/core/FLUXO-DA-RODADA.md). O agente das APIs começa sem depender do navegador. A leitura do LinkedIn vem desligada. Se ativada e autorizada, despache o segundo agente em paralelo e consolide os dois resultados uma única vez.

Antes de operar, cumpra a [regra de onboarding humano obrigatório](../../AGENTS.md#o-formulário-html-é-obrigatório-e-pertence-ao-humano). Rode `cd vagas && npm run onboarding`; sem registro humano, aguarde a pessoa concluir o HTML. Não preencha nem contorne por ela.

Leia as [instruções da instalação](../../AGENTS.md) e siga o runbook de [coleta](../../docs/coleta/README.md), incluindo as regras do subsistema ali vinculadas. Confira a configuração e use o quadro e as conexões escolhidos nesta instalação.

Mantenha esta execução na coleta e preparação. Preserve dados, estado, opt-in e autorizações de serviços pagos; buscar vagas não autoriza preencher ou enviar candidaturas. Para retomar candidaturas use [aplicar](../aplicar/SKILL.md); o [ciclo completo](../../vagas/RODADA-DIARIA.md) só entra quando esse escopo foi pedido.

Na coleta e na candidatura, siga a seção [Mensagens que a pessoa recebe durante a rodada](../../docs/mensagens-do-fluxo.md#mensagens-que-a-pessoa-recebe-durante-a-rodada) para publicar no chat o resultado da triagem, o plano de preparação e os pedidos de aval no momento de cada etapa. Se você executar uma etapa sem acesso ao chat, entregue a mensagem ao coordenador para publicação.
