import { idCanonico } from './dedupe.js';

const marcadores = vaga => [idCanonico(vaga), vaga.idExterno, ...(vaga.idsAlternativos ?? [])].filter(Boolean);
const fontesDaVaga = vaga => [vaga.fonte, ...(vaga.tambemVistoEm ?? [])].filter(Boolean);
export const indiceIdentidade = vagas => new Map((vagas ?? []).flatMap(v => marcadores(v).map(id => [id, v])));
export const vagaNaLinhaDeBase = (vaga, indice) => marcadores(vaga).map(id => indice.get(id)).find(Boolean);

function entidades(vagas) {
  const porId = new Map();
  const grupos = new Set();
  for (const vaga of vagas) {
    const ids = marcadores(vaga);
    if (!ids.length) continue;
    const ligados = new Set(ids.map(id => porId.get(id)).filter(Boolean));
    const grupo = ligados.values().next().value ?? { ids: new Set(), fontes: new Set() };
    grupos.add(grupo);
    for (const outro of ligados) {
      if (outro === grupo) continue;
      for (const id of outro.ids) { grupo.ids.add(id); porId.set(id, grupo); }
      for (const fonte of outro.fontes) grupo.fontes.add(fonte);
      grupos.delete(outro);
    }
    for (const id of ids) { grupo.ids.add(id); porId.set(id, grupo); }
    for (const fonte of fontesDaVaga(vaga)) grupo.fontes.add(fonte);
  }
  return [...grupos];
}

export function contarNovasUnicas(vagas, anteriores) {
  if (!Array.isArray(anteriores)) return null;
  const conhecidos = indiceIdentidade(anteriores);
  return entidades(vagas).filter(v => ![...v.ids].some(id => conhecidos.has(id))).length;
}

/** A fonte pode ter visto uma vaga também vista por outra. O total conta entidades uma vez. */
export function metricasPorFonte({ contadores = [], unicas = [], anteriores, prontas }) {
  const fonte = new Map();
  for (const c of contadores) {
    if (!c.fonte) continue;
    fonte.set(c.fonte, { brutas: Number.isSafeInteger(c.brutas) && c.brutas >= 0 ? c.brutas : null,
      unicas: 0, novasUnicas: Array.isArray(anteriores) ? 0 : null, prontas: Array.isArray(prontas) ? 0 : null });
  }
  const conhecidos = indiceIdentidade(anteriores);
  const idsProntas = new Set((prontas ?? []).flatMap(marcadores));
  for (const v of entidades(unicas)) {
    const ids = [...v.ids];
    const conhecida = ids.some(id => conhecidos.has(id));
    for (const nome of v.fontes) {
      if (!fonte.has(nome)) fonte.set(nome, { brutas: null, unicas: 0,
        novasUnicas: Array.isArray(anteriores) ? 0 : null, prontas: Array.isArray(prontas) ? 0 : null });
      const m = fonte.get(nome);
      m.unicas++;
      if (m.novasUnicas !== null && !conhecida) m.novasUnicas++;
      if (m.prontas !== null && ids.some(id => idsProntas.has(id))) m.prontas++;
    }
  }
  return Object.fromEntries(fonte);
}
