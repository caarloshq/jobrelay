// Catálogo executável compartilhado: mudar as fontes aqui exige conferir paridade.
import * as gupy from './fontes/gupy.js';
import * as remotar from './fontes/remotar.js';
import * as inhire from './fontes/inhire.js';
import * as vagasremotas from './fontes/vagasremotas.js';
import * as colunatech from './fontes/colunatech.js';
import * as arc from './fontes/arc.js';
import * as uxremotetalent from './fontes/uxremotetalent.js';
import * as uxjobs from './fontes/uxjobs.js';
import * as ats from './fontes/ats.js';
import * as gringas from './fontes/gringas.js';
import * as portais from './fontes/portais.js';
import * as importadas from './fontes/importadas.js';
import * as velrino from './fontes/velrino.js';
export function perfilDeDesign(perfil = {}, palavras = {}) {
  const cargo = String(perfil.cargo_alvo || '').trim();
  const texto = cargo || Object.keys(palavras.titulo_aceito || {}).join(' ');
  return /design|\bux\b|\bui\b/i.test(texto);
}
// Fontes que sairam do produto. A copia do catalogo em cada instalacao pode ainda cita-las.
const APOSENTADAS = new Set(['vagasux']);
/** O modo de leitura vem da versao instalada; nomes, notas e entradas proprias da pessoa ficam. */
export function combinarCatalogo(versao, pessoal = { fontes: [] }) {
  const proprias = new Map((pessoal.fontes || []).map(f => [f.id, f]));
  const daVersao = new Set(versao.fontes.map(f => f.id));
  return { ...versao, fontes: [
    ...versao.fontes.map(f => ({ ...proprias.get(f.id), ...f, nome: proprias.get(f.id)?.nome || f.nome })),
    ...[...proprias.values()].filter(f => !daVersao.has(f.id) && !APOSENTADAS.has(f.id)),
  ] };
}
export function criarFontes({ empresasAts = [], perfil = {}, palavras = {}, buscarVelrino } = {}) {
  const fontes = [gupy, remotar, inhire, vagasremotas, colunatech,
    { NOME: velrino.NOME, coletar: () => velrino.coletarDe({ perfil, palavras, ...(buscarVelrino ? { buscarJson: buscarVelrino, pausaMs: 0 } : {}) }) }];
  if (perfilDeDesign(perfil, palavras)) fontes.push(arc, uxremotetalent, uxjobs);
  fontes.push({ NOME: ats.NOME, coletar: () => ats.coletar(empresasAts) }, gringas,
    { NOME: portais.NOME, coletar: () => portais.coletar({ incluirDesign: perfilDeDesign(perfil, palavras), foco: perfil.mercado?.foco || 'ambos' }) }, importadas);
  return fontes.filter(f => !(perfil.fontes_desligadas || []).includes(f.NOME));
}
