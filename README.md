# JobRelay

Busque vagas em vários sites, organize as oportunidades em um quadro e use seu assistente de IA para preparar as candidaturas.

**[Instalar com um prompt](#instale-com-um-prompt)** · **[Baixar a última versão](https://github.com/caarloshq/jobrelay/releases/latest/download/jobrelay.zip)** · [Ver todas as releases](https://github.com/caarloshq/jobrelay/releases)

## O que ele faz por você

- **Busca vagas** em diferentes fontes, de acordo com seu perfil e o que você procura.
- **Organiza as oportunidades** em um quadro no seu computador ou no Notion.
- **Adapta seu currículo** para cada vaga, usando sua experiência e seus materiais.
- **Pode se candidatar por você** pelo navegador, se você autorizar. Você também pode usar só a busca e o quadro.

## Use pelo chat

Abra o **ChatGPT, Claude ou Gemini** e anexe o ZIP do JobRelay, se a conversa aceitar arquivos compactados. Se o ZIP não abrir, anexe ou copie o [guia Começar no chat](docs/COMECAR-NO-CHAT.md).

> Quero usar o JobRelay pelo chat. Leia o guia e me acompanhe no onboarding.

Quando há acesso à web, o assistente consulta a última release estável a cada nova rodada, conduz o onboarding, otimiza o currículo, busca vagas nas fontes disponíveis e configura o painel no Notion (recomendado) ou no Google Sheets. O modo chat prepara materiais e acompanha candidaturas informadas por você. Ao final, o assistente oferece a tarefa diária às 8h, com confirmação e conforme o agendador disponível. A Apify é opcional, por conexão autorizada e somente dentro da franquia gratuita.

## Instale com um prompt

Abra o **Claude Code ou o Codex** e cole:

```text
Instale a última release estável de https://github.com/caarloshq/jobrelay seguindo docs/instalar-com-agente.md, em uma pasta própria, sem sobrescrever meus projetos. Leia AGENTS.md e me acompanhe na configuração: meu currículo, as vagas que procuro e onde quero acompanhar as oportunidades. Pergunte se quero só buscar vagas ou também autorizar candidaturas. Crie uma tarefa para checar atualizações a cada três dias, seguindo ATUALIZAR.md, e confirme a próxima execução. Se não houver agendador disponível, me avise. Use meus dados sem inventar informações, não peça senhas ou chaves de acesso no chat e me avise antes de usar serviços pagos.
```

Você deve preencher pessoalmente o onboarding HTML e confirmar o resumo. Essa etapa é obrigatória, inclusive em instalações existentes sem registro humano; o assistente não pode fazê-la nem contorná-la por você. O assistente orienta a instalação e a preparação posterior do currículo. Tenha seu currículo em PDF ou DOCX. Você escolhe as conexões e confere os materiais antes de usá-los.

Prefere baixar a pasta? [Baixe o ZIP](https://github.com/caarloshq/jobrelay/releases/latest/download/jobrelay.zip), extraia e abra a pasta no assistente. Peça para seguir o `AGENTS.md`. O download corresponde à [última release publicada](https://github.com/caarloshq/jobrelay/releases/latest).

## Comandos para começar

No Claude Code, use os atalhos abaixo. No Codex, selecione a skill de mesmo nome no menu de skills ou faça o pedido por escrito.

| Comando | O que faz |
|---|---|
| `/onboarding` | Guia a configuração com você, prepara o currículo base e ajusta a busca. |
| `/adapt-resume` | Cria, revisa e adapta currículos a partir da base aprovada. |
| `/painel` | Abre ou organiza o quadro e acompanha as etapas das candidaturas. |
| `/coletar` | Busca, avalia e organiza vagas no seu quadro. |
| `/aplicar` | Retoma as vagas da fila e conduz as candidaturas que você autorizar. |

## Quer que ele se candidate por você?

Para candidaturas no navegador, use o [navegador isolado do JobRelay](docs/navegador.md). Ele permite que você faça login na mesma sessão usada pelo assistente, por um painel local. Esse acesso é opcional para quem só quer buscar vagas, organizar o quadro e adaptar currículos.

Se a candidatura exigir, entre no LinkedIn ou no portal da vaga nesse navegador. Faça o login diretamente no site. O assistente guia a conexão e pede as autorizações necessárias para candidatar. Serviços externos podem ter custos; ele deve avisar antes de usá-los.

A captura de Vagas, Postagens e Feed do LinkedIn é um **teste beta opcional**, usando sua profissão e seus cargos. Se quiser testar, o login no LinkedIn é obrigatório: entre pelo painel do navegador e avise o assistente quando terminar. As outras fontes continuam disponíveis sem ativar esse teste.

Vídeos, testes e outras ações pessoais ficam no [arquivo de pendências](local/aplicacao/PENDENCIAS-CANDIDATURAS.md). Enquanto a pendência não for resolvida, o assistente segue para outras vagas. Reencontrar o mesmo anúncio não inicia outra candidatura. Depois de confirmar e registrar um envio concluído, fecha somente a aba correspondente, preservando os rascunhos pendentes.

## Receba e instale atualizações

Na instalação pelo prompt, o assistente configura uma checagem **a cada três dias** e avisa quando houver uma nova versão. A tarefa depende do agendador e do computador disponíveis. Para instalar a atualização, peça **“atualize para a versão mais recente”**.

Antes de baixar e instalar uma versão encontrada ao iniciar uma rodada, o assistente pede sua confirmação.

O [guia de atualização na raiz](ATUALIZAR.md) identifica o repositório original, a [última release estável](https://github.com/caarloshq/jobrelay/releases/latest) e o caminho para preservar seus dados, inclusive em versões antigas.

## Se precisar de ajuda

[Configurar ou retomar](ONBOARDING.md) · [Instalação e detalhes técnicos](docs/instalar-com-agente.md) · [Fontes de vagas](docs/fontes-e-criterios.md)

## Créditos

Criado por [Carlos Henrique](https://www.linkedin.com/in/caarloshq), Product Designer, a partir da própria busca de trabalho. [Repositório original](https://github.com/caarloshq/jobrelay).

[Ferramentas e fontes utilizadas](docs/CREDITOS.md) · [Licença MIT](LICENSE)

## Requisitos e quadro experimental

Use Node.js **22.23.4 ou mais recente** para o pacote completo. O núcleo de coleta e o onboarding continuam compatíveis com Node.js 20; o navegador assistido exige Node.js 22, Chrome ou Chromium instalado e as dependências locais de `vagas/`. O quadro Astro em `app/` exige Node.js 22.23.4 e instalação própria de dependências.

`npm run quadro`, dentro de `vagas/`, continua abrindo o quadro operacional existente. O quadro Astro é experimental e tem execução separada; consulte [suas instruções](app/README.md). Exemplos, cópias privadas e testes locais não comprovam sincronização operacional com Notion nem login real. Os formatos de materiais estão em [materiais do onboarding](docs/materiais-onboarding.md).


## Avaliação por evidência (consulta opcional)

A instalação permite avaliar uma vaga com evidências do anúncio e do perfil, sem depender de uma nota de compatibilidade isolada. O comando `npm run --silent avaliar:aderencia` recebe um JSON no stdin com `vaga`, `evidencias` e a `politica` individual da pessoa. O resultado indica `aplicar`, `verificar` ou `descartar`, com os motivos. A decisão é consultiva, os controles de preparação e autorização de envio continuam vigentes.

A [referência de avaliação](docs/avaliacao-por-evidencia.md) apresenta o formato e exemplos sintéticos. Os pisos de remuneração e a decisão sobre experiência transferível pertencem à configuração de cada pessoa.

## Estrutura e compatibilidade da instalação

O motor fica em `core/`, a interface em `app/`, os procedimentos em `skills/` e os guias em `docs/`. Seus dados, configurações, respostas e materiais ficam em `local/`. As entradas usuais preparam essa estrutura automaticamente antes de operar; não é preciso executar um migrador manualmente no fluxo normal.

Os currículos base ficam em `local/curriculo/`. Ao entrar no quadro, a vaga ganha uma pasta como `local/candidaturas/0001 - Empresa - Cargo/`. Abra `Ficha.md` para consultar o anúncio e a etapa. Os documentos preparados para a vaga ficam nessa mesma pasta.

Quem atualiza da 1.5.3 confirma a release pelo comando que já usa. A conversão termina na próxima entrada normal, com preservação e conferência dos dados. As verificações de atualização e onboarding continuam obrigatórias. Pastas antigas mantidas por compatibilidade não são a fonte pessoal atual; use os caminhos em `local/`. `cd vagas` continua como fachada de comandos. Consulte [o procedimento e os bloqueios](ATUALIZAR.md) antes de declarar a instalação atualizada.
