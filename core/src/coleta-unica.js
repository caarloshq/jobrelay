// Cada agente devolve IDs fortes já reconciliados com os aliases da fila e a cobertura por rota.
// Não somar a mesma vaga encontrada em duas rotas ou duas fontes.
export function consolidarColeta({ api, linkedin }) {
  const ids = new Set(), rotas = [];
  let ocorrencias = 0;
  for (const [agente, resultado] of Object.entries({ api, linkedin })) {
    if (!Array.isArray(resultado?.rotas) || !resultado.rotas.length) throw new Error('COBERTURA_AUSENTE');
    for (const r of resultado.rotas) {
      if (!r?.nome?.trim() || !Array.isArray(r.ids) || !['completa','parcial','impedida','desligada'].includes(r.estado)
        || (r.estado !== 'completa' && !r.motivo?.trim()) || (['impedida','desligada'].includes(r.estado) && r.ids.length)) {
        throw new Error('COBERTURA_INVALIDA');
      }
      for (const id of r.ids) {
        if (typeof id !== 'string' || !id.trim() || id !== id.trim()) throw new Error('ID_INVALIDO');
        ids.add(id);
      }
      ocorrencias += r.ids.length;
      rotas.push({ agente, nome: r.nome, estado: r.estado, unicas: new Set(r.ids).size,
        ...(r.motivo ? { motivo: r.motivo } : {}), ...(r.retomada ? { retomada: r.retomada } : {}) });
    }
  }
  return { rotas, ids: [...ids], unicas: ids.size, repetidas: ocorrencias - ids.size,
    parcial: rotas.some(r => ['parcial','impedida'].includes(r.estado)) };
}
