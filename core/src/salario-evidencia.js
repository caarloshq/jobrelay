import { daFonte, doTexto, paraNumero } from './salario.js';
import { isDeepStrictEqual } from 'node:util';

// Os pisos pertencem à política da pessoa. Ausência de configuração exige verificação.
export function avaliarRemuneracaoComPolitica(salario, mercado, pisos = []) {
  const moeda = salario?.moeda?.toUpperCase();
  const periodo = salario?.periodo;
  const candidatos = pisos.filter(p => /^[A-Z]{3}$/.test(moeda ?? '') && p.moeda === moeda && p.periodo === periodo &&
    (!mercado || mercado === 'desconhecido' || p.mercado === mercado) && Number.isFinite(p.minimo) && p.minimo > 0);
  const piso = candidatos.length === 1 ? candidatos[0].minimo : null;
  const mercadoDaMoeda = candidatos.length === 1 ? candidatos[0].mercado : 'desconhecido';
  const de = salario?.de;
  const ate = salario?.ate;
  const minimo = Number.isFinite(de) ? de : null;
  const maximo = Number.isFinite(ate) ? ate : null;
  let estado = 'desconhecida';
  let faixaCruzaPiso = false;
  if (!salario?.conflito && piso !== null && (minimo === null || maximo === null || minimo <= maximo)) {
    if (maximo !== null && maximo < piso) estado = 'incompativel';
    else if (minimo !== null && minimo >= piso) estado = 'confirmada';
    else if (minimo !== null && maximo !== null && minimo < piso && maximo >= piso) { estado = 'confirmada'; faixaCruzaPiso = true; }
    else if (minimo !== null && maximo === null && salario?.valorUnico === true) estado = 'incompativel';
  }
  return { estado, faixaCruzaPiso, ausente: salario == null, conflito: salario?.conflito === true, moeda: moeda ?? null, periodo: periodo ?? null, de: minimo, ate: maximo, piso, mercado: mercadoDaMoeda };
}

// Captura USD/h com valor inferior a 1.000 e expressões em inglês, que o extrator legado não reconhece.
function extrairExplicito(descricao) {
  const valor = '([\\d.,]+(?:\\s*k)?)';
  const moeda = '(US\\$|USD|R\\$|BRL|EUR|GBP|CAD|AUD|MXN|CHF|INR|JPY|NZD|SGD|HKD|CNY|KRW|ARS|CLP|COP|PEN|ZAR|AED|SAR|SEK|NOK|DKK|PLN|CZK|ILS|TRY|RUB|€|£|₹|¥|₽|₩|\\$)';
  const periodo = '(?:\\s*\\/\\s*|\\s+per\\s+|\\s+por\\s+|\\s+ao\\s+|\\s+)(hourly|hour|hr|hora|h|monthly|month|m[eê]s|mensais|mensal|yearly|year|yr|ano|anualmente|anual|annually|annual)\\b';
  const re = new RegExp(`${moeda}\\s*${valor}(?:\\s*(?:-|–|—|a|to|até)\\s*(?:${moeda})?\\s*${valor})?${periodo}`, 'gi');
  const invertido = new RegExp(`${valor}(?:\\s*(?:-|–|—|a|to|até)\\s*${valor})?\\s*${moeda}${periodo}`, 'gi');
  const achados = [...descricao.matchAll(re), ...Array.from(descricao.matchAll(invertido), m => Object.assign([m[0], m[3], m[1], undefined, m[2], m[4]], { index: m.index }))]
    .sort((a, b) => a.index - b.index || b[0].length - a[0].length);
  const candidatos = [];
  let fimAnterior = 0;
  let textoRestante = descricao;
  for (const m of achados) {
    if (m.index < fimAnterior) continue;
    const prefixo = descricao.slice(Math.max(fimAnterior, m.index - 120), m.index).split(/[;\n]|[.!?]\s+/).at(-1);
    fimAnterior = m.index + m[0].length;
    const rotulos = [...prefixo.matchAll(/\b(?:sal[aá]rio|salary|remunera[cç][aã]o|compensation|base pay|pay rate|hourly rate|wage|budget|or[cç]amento|allowance|stipend|reimbursement|aux[ií]lio|benef[ií]cio|benefit|voucher|bolsa|bonus|b[oô]nus)\b/gi)];
    const ultimo = rotulos.at(-1)?.[0];
    const rotuloBeneficio = /^(?:budget|or[cç]amento|allowance|stipend|reimbursement|aux[ií]lio|benef[ií]cio|benefit|voucher|bolsa|bonus|b[oô]nus)$/i;
    const sufixo = descricao.slice(fimAnterior, fimAnterior + 55).split(/[;\n]|[.!?]\s+/)[0];
    const beneficioDepois = /^\s*(?:for\s+|para\s+|de\s+)?(?:(?:training|learning|education|equipment|wellness|treinamento|educa[cç][aã]o|equipamento)\s+)?(?:budget|allowance|stipend|reimbursement|benefit|aux[ií]lio|or[cç]amento|voucher|bonus|b[oô]nus)\b/i.test(sufixo);
    if ((ultimo && rotuloBeneficio.test(ultimo)) || (!ultimo && beneficioDepois)) {
      textoRestante = textoRestante.slice(0, m.index) + ' '.repeat(m[0].length) + textoRestante.slice(fimAnterior);
      continue;
    }
    const de = paraNumero(m[2]);
    const ate = m[4] === undefined ? null : paraNumero(m[4]);
    const normalizarMoeda = v => v?.toUpperCase().replace('US$', 'USD').replace('R$', 'BRL');
    if (!Number.isFinite(de) || de <= 0 || (ate !== null && (!Number.isFinite(ate) || ate < de)) || (m[3] && normalizarMoeda(m[1]) !== normalizarMoeda(m[3]))) return { valor: { conflito: true }, textoRestante };
    const unidade = m[5].toLowerCase();
    const periodoLido = ['hourly', 'hour', 'hr', 'hora', 'h'].includes(unidade) ? 'hora' : ['yearly', 'year', 'yr', 'ano', 'anualmente', 'anual', 'annually', 'annual'].includes(unidade) ? 'ano' : 'mes';
    const maximoSomente = ate === null && /(?:up to|até|ate|max(?:imum|imo)?)[\s:]*$/i.test(prefixo);
    const minimoSomente = ate === null && /(?:from|starting at|a partir de|mínimo|minimo|min(?:imum)?)[\s:]*$/i.test(prefixo);
    candidatos.push({ de: maximoSomente ? null : de, ate: maximoSomente ? de : ate, moeda: normalizarMoeda(m[1]), periodo: periodoLido, valorUnico: ate === null && !maximoSomente && !minimoSomente, trecho: m[0] });
    textoRestante = textoRestante.slice(0, m.index) + ' '.repeat(m[0].length) + textoRestante.slice(fimAnterior);
  }
  const primeiro = candidatos[0];
  const valorComparavel = ({ trecho, ...dados }) => dados;
  if (primeiro && candidatos.some(c => !isDeepStrictEqual(valorComparavel(c), valorComparavel(primeiro)))) return { valor: { conflito: true }, textoRestante };
  return { valor: primeiro ?? null, textoRestante };
}

export function resolverRemuneracaoPorEvidencia(vaga) {
  const bruto = vaga.salarioBruto;
  const moeda = bruto?.currency ?? bruto?.salaryCurrency;
  const fonte = typeof moeda === 'string' && moeda.trim() ? daFonte(bruto) : null;
  const numero = n => typeof n === 'number' ? n : n == null ? null : paraNumero(n);
  const estruturado = fonte && { ...fonte, de: numero(fonte.de), ate: numero(fonte.ate), moeda: fonte.moeda.toUpperCase() };
  if (estruturado && [estruturado.de, estruturado.ate].some(v => v !== null && (!Number.isFinite(v) || v <= 0))) return { periodo: null };
  const { valor: explicito, textoRestante } = extrairExplicito(vaga.descricao ?? '');
  if (explicito?.conflito) return { conflito: true };
  if ((explicito || estruturado) && /(?:\$|€|£|₹|¥|\b(?:USD|BRL|EUR|GBP|CAD|AUD|MXN|CHF|INR|JPY)\b)\s*\d|\d[\d.,]*\s*(?:USD|BRL|EUR|GBP|CAD|AUD|MXN|CHF|INR|JPY|€|£)\b/i.test(textoRestante)) return { conflito: true };
  // Fonte estruturada exige moeda declarada; texto explícito serve de evidência independente.
  if (estruturado && explicito && (estruturado.moeda !== explicito.moeda || estruturado.periodo !== explicito.periodo || estruturado.de !== explicito.de || estruturado.ate !== explicito.ate)) return { conflito: true };
  if (estruturado) return { ...estruturado, trecho: `${estruturado.moeda} ${estruturado.de ?? '?'} ${estruturado.ate ?? '?'} /${estruturado.periodo ?? '?'}` };
  if (explicito) return explicito;
  const legado = doTexto(textoRestante);
  // O extrator anterior presume USD para '$' e não retorna o trecho literal. Não confirmar por inferência.
  if (legado) return { ...legado, periodo: null };
  if (bruto && [bruto.from, bruto.to, bruto.de, bruto.ate, bruto.minSalary, bruto.maxSalary, bruto.salary_min, bruto.salary_max].some(v => v != null)) return { periodo: null };
  if (/(?:\$|€|£|₹|¥|₽|₩|\b(?:USD|BRL|EUR|GBP|CAD|AUD|MXN|CHF|INR|JPY|NZD|SGD|HKD|CNY|KRW|ARS|CLP|COP|PEN|ZAR|AED|SAR|SEK|NOK|DKK|PLN|CZK|ILS|TRY|RUB)\b)\s*\d|\d[\d.,]*\s*(?:USD|BRL|EUR|GBP|CAD|AUD|MXN|CHF|INR|JPY|NZD|SGD|HKD|CNY|KRW|ARS|CLP|COP|PEN|ZAR|AED|SAR|SEK|NOK|DKK|PLN|CZK|ILS|TRY|RUB|€|£|₹|¥|₽|₩)\b|\b(?:sal[aá]rio|salary|remunera[cç][aã]o|compensation|hourly rate|pay rate)\b[^.\n]{0,25}\d/i.test(textoRestante)) return { periodo: null };
  return null;
}
