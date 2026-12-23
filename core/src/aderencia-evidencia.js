// Avaliação proposta na spec 079. Recebe evidências extraídas da vaga e do Perfil;
// a decisão é calculada sem consultar a nota anterior ou alterar a ficha.
const CAMPOS_CONFIANCA = ['identidade', 'origem', 'completude', 'atualidade', 'evidencias'];
const CAMPOS_CONDICAO = ['regiao', 'modalidade', 'remuneracao', 'contrato'];
const ESTADOS_CONFIANCA = ['confirmada', 'parcial', 'desconhecida', 'conflitante'];

function textoPresente(valor) {
  return typeof valor === 'string' && valor.trim().length > 0;
}

function provaPresente(prova) {
  return textoPresente(prova?.fonte) && textoPresente(prova?.trecho);
}

function normalizarResponsabilidade(item) {
  const estados = ['atendida', 'transferivel', 'incompativel', 'desconhecida'];
  const estado = estados.includes(item?.estado) && provaPresente(item?.evidencia) && provaPresente(item)
    ? item.estado : 'desconhecida';
  return { ...item, descricao: item?.descricao || '', central: item?.central !== false, estado };
}

function normalizarRequisito(item) {
  const estados = ['atendido', 'incompativel', 'desconhecido', 'nao_aplicavel'];
  const trechoIdentificado = provaPresente(item);
  const estadoDemonstrado = estados.includes(item?.estado) && trechoIdentificado && provaPresente(item?.evidencia);
  return {
    ...item,
    obrigatorio: item?.obrigatorio !== false || item?.eliminatorio === true,
    eliminatorio: item?.eliminatorio === true,
    estado: estadoDemonstrado ? item.estado : 'desconhecido',
  };
}

function normalizarCondicao(item) {
  const estados = ['confirmada', 'incompativel', 'desconhecida'];
  const estado = item?.conflito !== true && estados.includes(item?.estado) && provaPresente(item)
    ? item.estado : 'desconhecida';
  return { ...item, estado };
}

function obterConfiabilidade(sinais) {
  const valores = CAMPOS_CONFIANCA.map(campo => sinais[campo]);
  if (valores.every(estado => estado === 'confirmada')) return 'alta';
  if (sinais.identidade !== 'confirmada' || sinais.completude !== 'confirmada' ||
      valores.some(estado => ['conflitante', 'desconhecida'].includes(estado))) return 'baixa';
  return 'media';
}

function obterAderencia(responsabilidades) {
  const centrais = responsabilidades.filter(item => item.central);
  if (!centrais.length || centrais.some(item => !textoPresente(item.descricao) || item.estado === 'desconhecida')) {
    return 'incompleta';
  }
  if (centrais.some(item => item.estado === 'incompativel')) return 'baixa';
  if (centrais.every(item => item.estado === 'atendida')) return 'alta';
  return 'parcial';
}

function normalizarEsforco(esforco) {
  if (esforco?.estado === 'conhecido' && Number.isFinite(esforco.minutos) && esforco.minutos >= 0) {
    return { estado: 'conhecido', minutos: esforco.minutos };
  }
  return { estado: 'desconhecido', minutos: null };
}

function normalizarPolitica(politica) {
  return {
    aderenciaParcial: politica?.aderenciaParcial === 'aplicar' ? 'aplicar' : 'verificar',
    condicoesDesconhecidasPermitidas: Array.isArray(politica?.condicoesDesconhecidasPermitidas)
      ? CAMPOS_CONDICAO.filter(campo => politica.condicoesDesconhecidasPermitidas.includes(campo)) : [],
  };
}

/**
 * Avalia uma requisição única a partir dos fatos fornecidos pelo responsável pela
 * leitura. Estados conclusivos sem fonte e trecho são convertidos em desconhecidos.
 * A ação descreve encaminhamento, sem conceder autorização de envio.
 */
export function avaliarAderencia(dados = {}, politica = {}) {
  dados = dados ?? {};
  const responsabilidades = (Array.isArray(dados.responsabilidades) ? dados.responsabilidades : [])
    .map(normalizarResponsabilidade);
  const requisitos = (Array.isArray(dados.requisitos) ? dados.requisitos : []).map(normalizarRequisito);
  const sinais = Object.fromEntries(CAMPOS_CONFIANCA.map(campo => [campo,
    ESTADOS_CONFIANCA.includes(dados.confiabilidade?.[campo]) ? dados.confiabilidade[campo] : 'desconhecida',
  ]));
  const condicoes = Object.fromEntries(CAMPOS_CONDICAO.map(campo => [campo, normalizarCondicao(dados.condicoes?.[campo])]));
  const regras = normalizarPolitica(politica);
  const confiabilidade = obterConfiabilidade(sinais);
  const aderenciaPreliminar = obterAderencia(responsabilidades);
  const aderencia = sinais.completude === 'confirmada' ? aderenciaPreliminar : 'incompleta';
  const esforco = normalizarEsforco(dados.esforco);
  const ressalvas = responsabilidades.filter(item => item.central && item.estado === 'transferivel')
    .map(responsabilidade => ({ tipo: 'experiencia_transferivel', responsabilidade }));
  const motivos = [];
  const impedimentos = [];
  const verificacoes = [];

  if (dados.encerrada) {
    if (provaPresente(dados.encerrada)) impedimentos.push({ tipo: 'encerramento', evidencia: dados.encerrada });
    else verificacoes.push({ tipo: 'encerramento_nao_comprovado' });
  }
  if (aderencia === 'baixa') {
    impedimentos.push({ tipo: 'escopo_incompativel', responsabilidades: responsabilidades.filter(item => item.central && item.estado === 'incompativel') });
  } else if (aderencia === 'incompleta') {
    verificacoes.push({ tipo: 'aderencia_incompleta' });
  } else if (aderencia === 'parcial' && regras.aderenciaParcial !== 'aplicar') {
    verificacoes.push({ tipo: 'aderencia_parcial' });
  }
  for (const requisito of requisitos) {
    if (!requisito.obrigatorio) continue;
    if (requisito.estado === 'incompativel' && requisito.eliminatorio) {
      impedimentos.push({ tipo: 'requisito_eliminatorio', requisito });
    } else if (['desconhecido', 'incompativel'].includes(requisito.estado)) {
      verificacoes.push({ tipo: 'requisito_obrigatorio_a_verificar', requisito });
    }
  }
  for (const [campo, condicao] of Object.entries(condicoes)) {
    if (condicao.estado === 'incompativel') {
      impedimentos.push({ tipo: 'condicao_incompativel', campo, condicao });
    } else if (condicao.estado === 'desconhecida') {
      const permitida = aderencia === 'alta' && regras.condicoesDesconhecidasPermitidas.includes(campo) &&
        condicao.conflito !== true && (campo !== 'remuneracao' || condicao.ausente === true);
      if (permitida) ressalvas.push({ tipo: 'condicao_desconhecida_permitida', campo, condicao });
      else verificacoes.push({ tipo: 'condicao_desconhecida', campo, condicao });
    } else if (campo === 'remuneracao' && condicao.faixaCruzaPiso === true) {
      ressalvas.push({ tipo: 'faixa_remuneracao_cruza_piso', campo, condicao });
    }
  }
  if (confiabilidade !== 'alta') verificacoes.push({ tipo: 'confiabilidade_insuficiente', sinais });

  // A identidade deve estar confirmada antes de atribuir um impedimento à requisição.
  // Um encerramento documental continua válido quando os demais dados estão incompletos.
  const podeDescartar = sinais.identidade === 'confirmada' && sinais.origem === 'confirmada';
  const impedimentoComprovado = impedimentos.some(({ tipo }) => tipo === 'encerramento' ||
    (sinais.evidencias === 'confirmada' && sinais.atualidade === 'confirmada'));
  const acao = podeDescartar && impedimentoComprovado ? 'descartar'
    : impedimentos.length || verificacoes.length ? 'verificar' : 'aplicar';
  motivos.push(...impedimentos, ...verificacoes);
  if (acao === 'aplicar') {
    motivos.push({ tipo: 'requisitos_e_condicoes_avaliados' });
    motivos.push(...ressalvas);
  }

  return {
    aderencia, aderenciaPreliminar, confiabilidade, acao, motivos, ressalvas,
    responsabilidades, requisitos, sinaisConfiabilidade: sinais, condicoes, esforco,
    prioridade: { aderencia, esforcoMinutos: esforco.minutos },
    notaLegada: Number.isFinite(dados.notaLegada) ? dados.notaLegada : null,
  };
}
