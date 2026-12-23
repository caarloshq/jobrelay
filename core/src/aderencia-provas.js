const CAMPOS_METADADOS = ['local', 'localizacao', 'cidade', 'estado', 'pais', 'modelo', 'remoto', 'contrato', 'mercado', 'encerrada', 'encerramento'];
export function metadados079DaVaga(vaga = {}) {
  const dados = { ...(vaga.metadados079 ?? {}), ...vaga, ...(vaga.metadados ?? {}) };
  const metadados = Object.fromEntries(CAMPOS_METADADOS.filter(campo => dados[campo] !== undefined && dados[campo] !== null)
    .map(campo => [campo, dados[campo]]));
  if (metadados.encerrada === true) metadados.encerramento = 'Inscrições encerradas';
  return metadados;
}

export function validarProvas(entrada, link, descricao, trechosPermitidos) {
  const consta = trecho => typeof trecho === 'string' && trecho.trim() && (descricao === undefined || descricao.includes(trecho));
  if ([...(entrada.requisitos ?? []), ...(entrada.responsabilidades ?? [])].some(r => r?.trecho && (r.fonte !== link || !consta(r.trecho)))) {
    throw new Error('TRIAGEM_ADERENCIA_REQUISITO_SEM_TRECHO_LITERAL');
  }
  const provaCondicao = c => c?.fonte === link && (consta(c.trecho) || trechosPermitidos.includes(c.trecho));
  if (Object.values(entrada.condicoes ?? {}).some(c => ['confirmada', 'incompativel'].includes(c?.estado) && !provaCondicao(c))) {
    throw new Error('TRIAGEM_ADERENCIA_CONDICAO_SEM_FONTE');
  }
  if (entrada.encerrada && !provaCondicao(entrada.encerrada)) throw new Error('TRIAGEM_ADERENCIA_ENCERRAMENTO_SEM_FONTE');
}
