import { avaliarAderencia } from './aderencia-evidencia.js';
import { validarProvas, metadados079DaVaga } from './aderencia-provas.js';
import { avaliarRemuneracaoComPolitica, resolverRemuneracaoPorEvidencia } from './salario-evidencia.js';

/** Avaliação consultiva para o perfil e a vaga fornecidos, sem alterar fichas ou autorizações. */
export function avaliarAnuncioPorEvidencia({ vaga, evidencias, politica = {} } = {}) {
  if (!vaga?.id || !vaga?.link || typeof vaga.descricao !== 'string' || !vaga.descricao.trim() || !evidencias) {
    throw new Error('AVALIACAO_EXIGE_ANUNCIO_E_EVIDENCIAS');
  }
  const metadados = metadados079DaVaga(vaga);
  const trechos = Object.values(metadados).flat().filter(v => typeof v === 'string' && v.trim());
  const salario = resolverRemuneracaoPorEvidencia(vaga);
  const remuneracao = avaliarRemuneracaoComPolitica(salario, vaga.mercado, politica.pisos ?? []);
  if (remuneracao.estado !== 'desconhecida' && salario?.trecho) trechos.push(salario.trecho);
  const encerrada = metadados.encerrada === true ? { fonte: vaga.link, trecho: 'Inscrições encerradas' } : evidencias.encerrada;
  const dados = { ...evidencias, ...(encerrada ? { encerrada } : {}), condicoes: {
    ...evidencias.condicoes, remuneracao: { ...remuneracao, fonte: vaga.link, trecho: salario?.trecho ?? '' },
  } };
  validarProvas(dados, vaga.link, vaga.descricao, trechos);
  return avaliarAderencia(dados, politica);
}
