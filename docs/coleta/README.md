# Coleta e preparação de vagas

Os caminhos de dados e comandos deste guia partem da raiz da instalação; `cd vagas` continua como entrada de compatibilidade. As fontes atuais ficam em `local/`, não nos snapshots antigos.

Antes de navegar no LinkedIn, seguir [a cadência e a interrupção por limites](../core/LINKEDIN-LIMITES.md). O procedimento vale para todas as frentes e não comprova liberação de acesso.

## Conferir a captura da Apify antes de contar novidades

Consultar as execuções bem-sucedidas da Task configurada e do mesmo Actor, incluindo execuções avulsas. Comparar horário e dataset antes de selecionar a captura mais recente; uma consulta limitada à Task não comprova o último resultado do Actor. Reimportar o dataset existente, sem disparar nova coleta paga para corrigir uma importação. Registrar run, horário com fuso e cobertura consultada. Falha de consulta fica explícita.

Passar no filtro automático é apenas a primeira triagem. Ler a descrição, retirar incompatibilidades comprovadas e cruzar IDs, aliases e requisição com o histórico. Separar vagas novas, já enviadas, descartadas, duplicatas e pendentes de conferência. Não contar cache como envio nem ausência de registro como prova de nunca ter aplicado. Validade ou identidade incerta permanece pendente, fora da contagem de vagas prontas.

O relatório local mostra registros brutos, requisições únicas, inéditas no cache anterior e prontas. Uma requisição pode aparecer nos números de duas fontes e contar uma vez no total. Cache inicial sem histórico registrado deixa a novidade como “não medido”. A coleta deixa a coluna de prontas sem valor até a fonte da aplicação comprovar essa etapa.

Leia o [fluxo vigente da rodada](../core/FLUXO-DA-RODADA.md): regras no início, confirmação de atualização, coleta salva/conferida antes de aplicar, revisor por candidatura e melhorias opcionais somente após a aplicação. O fluxo governa a sequência; este documento conserva os procedimentos especializados.

Esta é a entrada independente para buscar, avaliar e preparar vagas. Execute os comandos dentro de `vagas/`. A aplicação tem [runbook próprio](../aplicacao/README.md); o [ciclo completo](../core/RODADA-DIARIA.md) encadeia ambos quando autorizado. Leia também [as regras do subsistema](../core/AGENTS.md).

A coleta conserva os papéis de busca, preparação, maestro e revisão. Ela atualiza o quadro local por padrão; Notion é opcional e exige conexão autorizada para sincronizar. A coleta operacional lê e grava o quadro local persistido e enfileira a sincronização pendente; GUI e preflight de candidatura com Notion exigem snapshot completo da própria instalação. Nenhuma coleta autoriza o preenchimento ou envio de candidatura.

## Recuperar o anúncio individual e confirmar inscrição

Use a URL individual e a identidade publicadas pela origem. Uma resposta HTTP 200, resultado de busca, perfil da empresa, página de login, listagem de agregador ou casca JavaScript não confirma inscrição. Considere a vaga aberta apenas com status explícito da API pública da própria requisição ou evidência de inscrição na página individual. A descrição deve vir do anúncio correspondente; trecho truncado fica pendente. Confirme empresa, cargo, ID, URL canônica, datas e requisitos. Ausência de salário fica vazia. Bloqueio, timeout e acesso inconclusivo ficam em Revisar, separados de encerramento explícito. Não recrie URL por palpite; se a origem mudar de endereço, confira a mesma identidade antes de substituir o link existente.

| Fonte | Recuperação quando a página falhar |
|---|---|
| InHire | Extraia tenant de `<tenant>.inhire.app` e UUID do anúncio. Consulte GET `https://api.inhire.app/job-posts/public/pages/<UUID>` com cabeçalhos `X-Inhire-Client: web-inhire` e `X-Tenant: <tenant>`. Confira jobId e status; recupere displayName, description, publishedAt e workplaceType. Gere o link `https://<tenant>.inhire.app/vagas/<UUID>/<slug-do-displayName>` a partir do cargo retornado, inclusive quando o link indexado termina em `/-`. A página depende de JavaScript; use navegador renderizado quando o chat não puder enviar cabeçalhos. Reavalie banco de talentos pelo título e descrição reais. |
| Greenhouse | Use GET `https://boards-api.greenhouse.io/v1/boards/<empresa>/jobs/<ID>?content=true` (host regional quando aplicável). Confira id e content, e preserve a URL pública do anúncio, não a URL JSON. |
| Lever | Use GET `https://api.lever.co/v0/postings/<empresa>/<UUID>?mode=json` (host EU quando aplicável). Confira id, descrição e hostedUrl; 404 ou erro da ferramenta exige nova conferência, não equivale automaticamente a vaga encerrada. |
| Ashby | Consulte `https://api.ashbyhq.com/posting-api/job-board/<empresa>` quando a ferramenta e as regras do provedor permitirem; localize a requisição exata pelo UUID em jobUrl ou ID. Use descrição e link oficiais da vaga. |
| Workable | Consulte a listagem pública `https://apply.workable.com/api/v1/widget/accounts/<empresa>?details=true` e compare shortcode/ID com a URL. |
| SmartRecruiters | Consulte `https://api.smartrecruiters.com/v1/companies/<empresa>/postings/<ID>`; confira a identidade e recupere descrição, usando o link público em jobs.smartrecruiters.com. |
| Demais fontes nacionais e internacionais | Abra o anúncio individual; procure JobPosting estruturado e ação de inscrição explícita. Em agregadores, siga somente o link individual do empregador/ATS associado à vaga e confira a identidade e o cargo. Se não puder abrir por JavaScript, login ou bloqueio, use acesso humano/navegador autorizado ou mantenha Revisar, sem inventar descrição nem contornar restrições. |

Em todas as fontes, registre o que foi confirmado e por qual URL ou API, inclusive encerramento e indisponibilidade. Registre cobertura parcial quando a consulta falhar. Sem descrição integral, não atribua a parcela de leitura; sem inscrição comprovada, use o teto de não validada e mantenha pendência fora de candidaturas prontas. Preserve status humano, recibos e histórico existentes ao reparar a URL.

## 1. O quadro é o estado

Desde 2026-09-14 o estado das vagas mora em `local/data/quadro.json`, o quadro local (`cd vagas && npm run quadro` abre no navegador). A rodada lê esse arquivo sozinha: não existe passo de espelhar. Vaga com status `Já apliquei`, `Entrevista` ou `Cancelada` está **concluída**: sai do radar e da fila de leitura, e continua no quadro com o histórico. `Avaliar` e `Aplicar` seguem ativas.

Quem escolhe Notion usa `cd vagas && npm run estado -- --fonte notion --database-id <id>` e consulta a database completa via conexão autorizada do agente. O snapshot normalizado é importado por `cd vagas && npm run estado -- --importar <arquivo.json>` para `local/data/notion.json`. Não chamar `arquivo.espelhar()` em modo Notion. Na GUI e no preflight de candidatura com Notion, o quadro local fica preservado e não substitui a fonte de status. A coleta operacional pode atualizar o estado local e a fila de sincronização sem liberar aplicação. Antes de preencher ou enviar, reconsultar o Notion; o verificador recusa snapshot com mais de cinco minutos, futuro ou sem Gaps.

**Nunca edite o `quadro.json` à mão nem apague uma vaga dele.** Pra mover por código, `quadro.mover(id, status, { por: 'agente' })`: fica no histórico.

Ao usar Notion, preencher `Salário` conforme a [regra do subsistema](../core/AGENTS.md#regras-invioláveis), inclusive quando o anúncio não informa remuneração.

## 2. Coletar

```bash
cd vagas && npm run rodada
```

Roda camadas 1, 3 e 4. Expurga do cache o que não passa mais no filtro atual — apertar uma regra em `local/config/` tem efeito aqui, sem precisar refetch.

Para uma rodada adicional no mesmo dia, usar `cd vagas && npm run rodada -- --forcar` para atualizar as outras fontes no mesmo dia. `--forcar` só libera a repetição da rodada local; a cota paga do Apify continua limitada a uma tentativa diária.

## 2.5. Camada 4 — LinkedIn

A primeira rodada do dia com Apify configurada verifica automaticamente os créditos do plano gratuito e o limite rígido. Com saldo disponível, grava a intenção em `local/data/cota-apify.json` antes do POST e limita a execução do Actor ou da Task ao saldo gratuito. Se a franquia estiver esgotada ou não verificável, a coleta segue pelas demais fontes sem novo disparo nem pedido de confirmação. As rodadas seguintes consultam a cota e reutilizam o último run por GET quando a franquia gratuita ainda permite a leitura, sem novo POST. O saldo é conferido novamente antes de baixar o dataset. Se o POST teve resposta incerta, manter a cota consumida e conferir o run existente; não repetir o disparo.

Sem `APIFY_TOKEN` em `local/.env`, a camada 4 não entra e as outras seguem normalmente. Com o token, a primeira tentativa paga usa o Actor de `local/config/linkedin.json` com a busca de lá; com `APIFY_TASK` também no `.env`, a Task manda e o arquivo é ignorado. As consultas seguintes do dia usam o último run por GET.

Para reimportar o último dataset sem novo disparo também fora da rodada:

```bash
cd vagas && npm run apify -- --ultimo
```

## 3. Camada 2 — só se a 1 vier fraca

Não é todo dia. Se a camada 1 trouxe pouca vaga nova, rodar os dorks de `local/config/dorks.json` com `WebSearch` (o do Node rate-limita, ver `docs/core/AGENTS.md`), jogar as URLs num arquivo e:

```bash
cd vagas && npm run enriquecer -- --arquivo ../local/data/urls-camada2.txt
```

## 4. Ler a fila

```bash
cd vagas && npm run pendentes
```

A fila já reflete o filtro de hoje, os julgamentos de hoje e o quadro de hoje — ela não confia no veredito congelado no cache.

Ordenada por **teto**: quanto a vaga chegaria se a leitura fosse ótima. **Ler vaga com teto abaixo de 65% não muda decisão nenhuma** — deixar para depois é escolha legítima quando a fila está grande.

```bash
cd vagas && npm run pendentes -- --ler 12
```

Para cada vaga lida, registrar o julgamento contra `local/curriculo/base_content_pt.json`:

```js
import { registrar } from './src/semantico.js';
registrar('<id externo>', { nota: 0..40, resumo: '...', gaps: '...', descricao: '<texto lido>' });
```

Passar `descricao` grava a impressão digital do texto. Se o anúncio for reeditado depois, a vaga volta para a fila marcada — a nota antiga falava de outro texto.

O `resumo` **descreve a vaga primeiro e fecha com o encaixe**. Todo fato de encaixe citado tem que existir no `base_content`.

### Julgamento semântico com evidência

Distribuir os 40 pontos em quatro eixos de 0 a 10: trabalho exigido, experiência
no domínio, métodos/ferramentas e escopo/senioridade. Em cada eixo, usar 0 quando
não há evidência ou há incompatibilidade; 5 quando há experiência transferível ou
cobertura parcial; 10 quando os requisitos centrais têm prova direta. Valores
intermediários precisam justificativa. Registrar a decomposição e a evidência em
`local/data/leituras/<id-seguro>.json` e manter em `semantico.json` a parcela total no
formato que o código já consome. Não reescrever julgamentos antigos sem reler.

O idioma já recebe desconto na parcela determinística, então não descontar duas
vezes. Remoto, país elegível e inscrição aberta são conferências de elegibilidade,
não pontos que uma competência compensa. Falta de dado não equivale a requisito
atendido; deve aparecer no resumo/gaps e ser resolvida antes de candidatura.

## 5. O quadro já recebeu as novas

A coleta registra toda vaga aprovada no quadro, em `Avaliar`, com o retrato dela (título, empresa, link, nota). Não há o que publicar. O que a leitura semântica muda (nota, resumo, gaps) aparece no card na hora, porque o quadro lê o cache hidratado com as regras de hoje.

Vaga sem julgamento aparece no card com `~` e não passa de 60%: isso é informação, não erro.

## 6. Currículo das vagas acima do corte

**Corte: 75%** (`local/config/perfil.json` → `curriculo.gerar_instrucao_acima_de`). Abaixo disso não se gera nada — nem `.md`, nem arquivo.

```bash
cd vagas && npm run instrucoes          # usa o corte do perfil
```

Isso escreve `local/candidaturas/<ID - Empresa - Cargo>/instrucao.md`, que diz quais baldes de ênfase a vaga acionou. **O `.md` é insumo, não entrega.**

O script imprime "Confira os .md e me diga quais aprovar" — isso é resíduo de modo interativo. **Na rodada agendada não existe aprovação a esperar: gerar o currículo de toda vaga do corte, sempre, sem pausar.** Decidido em 2026-08-03, depois que uma rodada parou nesse passo esperando um "sim" que nunca vem porque você não está olhando às 09:05.

Em seguida, para cada vaga do corte, rodar a skill `skills/adapt-resume/SKILL.md`:

1. Copiar `local/curriculo/base_content_pt.json` (ou `_en` se a vaga for em inglês) para `local/candidaturas/<ID - Empresa - Cargo>/content.json`
2. Adaptar **só a cópia**, seguindo as regras invioláveis da skill: reordenar e realçar, nunca inventar
3. Gerar o arquivo:

```bash
python3 skills/adapt-resume/generate_resume.py "local/candidaturas/<ID - Empresa - Cargo>/content.json" "local/candidaturas/<ID - Empresa - Cargo>/<Seu Nome> - <Cargo da Vaga> - <Empresa>.pdf"
```

**PDF ou DOCX sai da extensão.** PDF é o padrão; usar `.docx` quando o formulário da vaga recusa PDF e só aceita Word — informação que só aparece na página de candidatura, então na dúvida gerar PDF.

4. Conferir antes de dar como pronto: ≤ 2 páginas, texto selecionável, **zero travessão**, números travados conferidos.
5. O caminho do arquivo fica em `local/candidaturas/<ID - Empresa - Cargo>/`; o card do quadro mostra o resumo e os gaps.

⚠️ **Anexar o arquivo no campo `Currículo` exige o token de File Upload**, que só você cria e põe em `local/.env`. Enquanto ele não existir, preencher só `Currículo (caminho)` e dizer que o anexo ficou pendente. Não fingir que anexou.

## 7. Fechar

Guardar os materiais e registros da rodada. Não commitar nem publicar como efeito
automático da candidatura; seguir a autorização de versionamento do workspace.

O resto não vai pro git de propósito, e não é esquecimento:

| | Por que fica de fora |
|---|---|
| `local/data/vagas.json` | cache, reconstruído a cada rodada |
| `local/data/quadro.json` | **o quadro**: estado e histórico de cada vaga. Nunca se apaga; cópia diária em `local/data/backups/` |
| `local/candidaturas/` | rascunho de trabalho da skill; o entregável é o PDF |

Relatar a você, curto: quantas novas, quantas lidas, o topo da lista, e o que ficou pendente.

---

## Ordem, e por que ela é essa

Conferir a fonte de estado antes de coletar, porque coletar sem saber o que está concluído reoferta vagas já resolvidas. Ler antes de publicar, porque vaga sem nota entra no board com número incompleto. Publicar só as novas, porque o board é radar, não histórico. Currículo por último, porque ele depende da nota final estar fechada.

## O que a tarefa agendada NÃO faz

- **Não gera currículo abaixo de 75%.** Nem `.md`. Vaga de 74% que virar interessante se pede na mão, com `cd vagas && npm run instrucoes -- --id <id>`.
- **Não muda status sem evento comprovado.** Candidatura confirmada pode receber o
  status previsto acima; intenção de aplicar não equivale a envio.
- **Não inventa nada no currículo.** A skill parte do `base_content` verificado e só reordena e realça. Vaga pede skill que você não tem: a skill não entra, vira linha em `Gaps`.
- **Não edita `local/data/quadro.json` à mão.**

## Revisar os textos da triagem

Antes de registrar resumo e gaps, aplicar [review-escrita](../../skills/review-escrita/SKILL.md) ao texto autoral. A varredura mecânica ajuda a encontrar frases vazias; a leitura editorial confere cada afirmação contra anúncio e currículo. Não varrer a descrição copiada do empregador como texto autoral. Requisito sem prova permanece em gaps.


## Conferir títulos descartados por área

A partir desta implementação, o relatório diário guarda a frequência dos títulos rejeitados pelo motivo `titulo fora da area`. Em `vagas/`, execute `npm run descartes` para ver os mais frequentes, `npm run descartes -- --limite 40` para ampliar a lista ou `npm run descartes -- --json` para consultar os dados. A leitura usa os relatórios diários existentes e não muda filtros, notas, quadro ou candidaturas. Rodadas antigas sem esse campo aparecem como sem títulos registrados; seus totais de descarte não permitem reconstruir os nomes.

Comunicação com a pessoa: seguir [Mensagens do fluxo](../mensagens-do-fluxo.md). O resumo da coleta mantém seus números; o encerramento dos envios não apresenta quantidades.

## Revisão semanal das fontes

A primeira coleta concluída a partir de segunda-feira, no horário local, cria `local/data/fontes-semana-AAAA-MM-DD.json`. A data no nome é a segunda-feira. O motor reaproveita as respostas da coleta. O agente da rodada faz a manutenção após percorrer a fila, sem iniciar outra coleta nem criar um agendamento.

1. Leia o relatório da semana e compare com os estados e contadores da rodada. Confira as fontes habilitadas que não retornaram amostra, as que perderam descrições e as que mudaram de volume ou formato. Registre separadamente as fontes que não rodaram por configuração, cota ou indisponibilidade. Confira o resultado da leitura pelo navegador somente quando habilitada. Não confunda uma busca válida sem vagas com falha.
2. Para cada falha, reproduza o problema com a resposta disponível ou uma amostra pública sem dados pessoais. Rode o teste antes de editar. Se a causa for local, corrija apenas o coletor afetado e seu teste de regressão. Preserve alterações alheias. Não altere credenciais, custos, filtros pessoais, acesso, regras de envio ou verificação de certificados. Não publique nem faça commit.
3. Repita o teste e a regressão de fontes. Só considere a falha local corrigida com prova. Se a causa for externa, informe o bloqueio e confira a recuperação na próxima coleta normal. Se os testes falharem, desfaça somente a alteração feita nesta manutenção e registre a pendência.
4. No relatório da rodada, registre a semana, cada fonte afetada, a causa, a correção e o resultado dos testes. Se a execução parar antes desse registro, retome o diagnóstico pelo mesmo arquivo. Não repita uma revisão já concluída nem cobre outra consulta.
