# Avaliar a aderência profissional por evidências

Use a avaliação consultiva para analisar uma vaga completa, a experiência profissional previamente confirmada e as condições da pessoa candidata. A análise retorna a aderência, a confiabilidade, a ação proposta, os motivos e as ressalvas. A nota antiga pode ser informada como referência, sem alterar a elegibilidade.

Execute na raiz da instalação, com um JSON de entrada preparado somente com as informações necessárias do perfil e do anúncio:

```sh
npm run --silent avaliar:aderencia < avaliacao.json
```

O comando também está disponível em `core/` e na fachada `vagas/`. Ele usa apenas os dados recebidos e imprime JSON, sem alterar o quadro ou a fila. `aplicar` indica compatibilidade avaliada e conserva as travas próprias do processo de candidatura.

## Estrutura da entrada

Este exemplo inteiramente fictício demonstra a política individual. Os valores e a profissão são parâmetros de exemplo.

```json
{
  "vaga": {
    "id": "teste:1",
    "link": "https://empresa.example/jobs/1",
    "descricao": "Remote QA Engineer. Salary 4500 CAD/month.",
    "modelo": "remoto",
    "mercado": "internacional"
  },
  "evidencias": {
    "responsabilidades": [{
      "descricao": "QA Engineer",
      "central": true,
      "estado": "atendida",
      "fonte": "https://empresa.example/jobs/1",
      "trecho": "Remote QA Engineer",
      "evidencia": {"fonte": "Perfil sintético", "trecho": "Experiência em QA"}
    }],
    "requisitos": [],
    "confiabilidade": {
      "identidade": "confirmada", "origem": "confirmada", "completude": "confirmada", "atualidade": "confirmada", "evidencias": "confirmada"
    },
    "condicoes": {
      "modalidade": {"estado": "confirmada", "fonte": "https://empresa.example/jobs/1", "trecho": "Remote QA Engineer"},
      "regiao": {"estado": "desconhecida"},
      "contrato": {"estado": "desconhecida"}
    }
  },
  "politica": {
    "aderenciaParcial": "verificar",
    "pisos": [{"moeda": "CAD", "periodo": "mes", "mercado": "internacional", "minimo": 4000}],
    "condicoesDesconhecidasPermitidas": []
  }
}
```

A remuneração é calculada pelo comando a partir do salário estruturado e da descrição. Um benefício monetário é tratado como benefício. Valores conflitantes exigem conferência. A lista de pisos pode incluir múltiplas moedas, períodos e mercados, com valores definidos pela pessoa. Um piso único por combinação é necessário para confirmar compatibilidade salarial.

As condições e requisitos desconhecidos levam a `verificar` quando podem alterar a decisão. A análise precisa de trechos literais da descrição e fontes vinculadas à mesma requisição. Ao mudar o anúncio, seus metadados ou a política individual, gere nova avaliação antes de encaminhar a vaga. O filtro, a coleta, o arquivamento e as autorizações operacionais existentes continuam vigentes. A adoção do fluxo operacional por evidências depende da integração e validação do gate de cada instalação.
