import { CAMPO_PROTEGIDO, VALOR_PROTEGIDO } from './dados-protegidos.js';

const normal = s => typeof s === 'string'
  ? s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[\s?*:!.]+$/, '') : '';
const booleanos = new Map([['sim', true], ['yes', true], ['verdadeiro', true], ['true', true],
  ['não', false], ['nao', false], ['no', false], ['falso', false], ['false', false]]);
const decisaoOuAteste = /\b(?:autoriza (?:o|a|que)|autorizo|consent\w*|aceito|concord\w*|agree\w*|sign(?:ature|ing)?|assin\w*|declaro|certif\w*|acknowledge\w*|accept(?:.{0,64})(?:terms|conditions|policy|agreement|statement)|do you accept|i accept)\b/i;
const idLocal = id => typeof id === 'string' ? id.replace(/^(?:(?:local|quadro):)+/, '') : '';

export function adaptarValorAoFormulario(valor, alternativas = [], { multisselecao = false } = {}) {
  const valores = Array.isArray(valor) ? (multisselecao ? valor : []) : [valor];
  if (!valores.length || valores.some(v => !['string', 'boolean', 'number'].includes(typeof v) ||
      (typeof v === 'string' && !v.trim()) || (typeof v === 'number' && !Number.isFinite(v)))) return null;
  const opcoes = alternativas.map(o => typeof o === 'string' ? o : o?.rotulo).filter(o => typeof o === 'string');
  if (!alternativas.length) {
    if (Array.isArray(valor)) return null;
    return typeof valor === 'boolean' ? (valor ? 'Sim' : 'Não') : String(valor);
  }
  const traduzidas = valores.map(v => {
    const alternativasValidas = opcoes.filter(o => typeof v === 'boolean' ? booleanos.get(normal(o)) === v : normal(o) === normal(String(v)));
    return alternativasValidas.length === 1 ? alternativasValidas[0] : null;
  });
  if (traduzidas.includes(null) || new Set(traduzidas).size !== traduzidas.length) return null;
  return Array.isArray(valor) ? traduzidas.join(', ') : traduzidas[0];
}

/** Só resolve fatos explicitamente registrados com aliases, escopo e fonte. */
export function resolverFatoDeFormulario({ perfil, pergunta, ids = [], alternativas = [], multisselecao = false, data = new Date().toISOString().slice(0, 10) }) {
  const rotulo = normal(pergunta);
  if (!rotulo || CAMPO_PROTEGIDO.test(rotulo) || decisaoOuAteste.test(rotulo)) return null;
  const chaves = new Set(ids.map(idLocal).filter(Boolean));
  const fatos = perfil?.confirmacoes?.operacionais_formulario;
  if (!Array.isArray(fatos)) return null;
  const combina = fatos.filter(f => f?.natureza === 'fato' && Array.isArray(f.rotulos) && f.rotulos.some(r => normal(r) === rotulo) &&
    typeof f.fonte === 'string' && f.fonte.trim() && /^\d{4}-\d{2}-\d{2}$/.test(f.data) && f.data <= data &&
    (!f.ate || (/^\d{4}-\d{2}-\d{2}$/.test(f.ate) && f.ate >= data)) &&
    (f.escopo === 'geral' || chaves.has(idLocal(f.escopo))));
  combina.sort((a, b) => b.data.localeCompare(a.data) || Number(a.escopo === 'geral') - Number(b.escopo === 'geral'));
  const primeira = combina[0];
  if (!primeira) return null;
  const contemporaneas = combina.filter(f => f.data === primeira.data && (f.escopo === 'geral') === (primeira.escopo === 'geral'));
  const valores = new Set(contemporaneas.map(f => JSON.stringify(f.valor)));
  if (valores.size !== 1) return { conflito: true };
  const valor = adaptarValorAoFormulario(primeira.valor, alternativas, { multisselecao });
  return valor === null || VALOR_PROTEGIDO.test(valor) ? null : { valor, fonte: primeira.fonte, data: primeira.data };
}
