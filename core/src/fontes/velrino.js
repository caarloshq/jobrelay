import { evidenciaModalidade } from '../modalidade.js';
// Velrino Jobs: issues públicas do repositório GitHub velrino/jobs.
//
// Cada issue aberta descreve um anúncio em seções Markdown (## Company,
// ## Job title, ## Eligible location...). A coleta lê somente issues abertas
// com o rótulo work:remote, pela Search API pública, sem token.
//
// A consulta segue o cargo da instalação: consultas_estreitas, depois as
// chaves de titulo_aceito e, sem nenhuma das duas, cargo_alvo. Cada termo vira
// uma consulta própria, com a frase buscada no título (in:title), e
// URLSearchParams codifica o parâmetro q inteiro. O corte por título, exclusões
// e senioridade fica com o filtro da rodada (src/filtro.js), como nas outras
// fontes de busca.
//
// A issue é a vitrine, não a candidatura: `link` é sempre a URL original do
// anúncio e a issue fica em `linkIssue`. Issue sem URL original válida não
// vira vaga, porque a rodada grava as aprovadas direto no quadro. O anúncio
// entra como não validado.
import { buscar, dormir, limparHtml, novoContador, normalizarTexto } from '../util.js';
import { palavras as palavrasConfig, perfil as perfilConfig } from '../config.js';
import { avaliarElegibilidade } from './intl.js';
import { partesDoLocal } from './gringas.js';
import { urlPublica } from './importadas.js';

export const NOME = 'Velrino Jobs';
export const REPO = 'velrino/jobs';
export const ROTULO_REMOTO = 'work:remote';
const API = 'https://api.github.com/search/issues';
// A Search API sem token aceita poucas chamadas por minuto: 4 termos x 2
// páginas cabem com folga. O que passar disso é declarado como parcial.
export const MAX_CONSULTAS = 4;
export const MAX_PAGINAS = 2;
export const POR_PAGINA = 50;
const PAUSA_MS = 1000;
const MAX_CORPO = 64 * 1024;
const ISSUE = /^https:\/\/github\.com\/velrino\/jobs\/issues\/\d+$/i;

const objeto = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const semMarkdown = s => String(s || '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`>#]+/g, ' ');
const curto = (s, max = 300) => {
  const t = limparHtml(semMarkdown(s)).trim();
  return t ? t.slice(0, max) : null;
};

/** Termo seguro para frase entre aspas: sem aspas, barra invertida ou controle. */
export function termoSeguro(valor) {
  if (typeof valor !== 'string') return null;
  const t = valor.normalize('NFC').replace(/[\u0000-\u001f\u007f"\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
  return t || null;
}

/** Termos de busca a partir das palavras e do cargo da instalação, sem repetição. */
export function termosDeBusca(perfil = {}, palavras = {}) {
  const estreitas = Array.isArray(palavras.consultas_estreitas) ? palavras.consultas_estreitas : [];
  const aceitos = Object.keys(objeto(palavras.titulo_aceito) ? palavras.titulo_aceito : {});
  const cargo = typeof perfil.cargo_alvo === 'string' ? [perfil.cargo_alvo] : [];
  const base = estreitas.length ? estreitas : aceitos.length ? aceitos : cargo;
  const vistos = new Set();
  const termos = [];
  for (const bruto of base) {
    const t = termoSeguro(bruto);
    const chave = normalizarTexto(t);
    if (!t || vistos.has(chave)) continue;
    vistos.add(chave);
    termos.push(t);
  }
  return termos;
}

/** Uma frase por consulta; URLSearchParams faz a codificação. */
export function urlConsulta(termo, pagina = 1) {
  const q = `repo:${REPO} is:issue is:open label:"${ROTULO_REMOTO}" in:title "${termo}"`;
  const params = new URLSearchParams({ q, per_page: String(POR_PAGINA), page: String(pagina), sort: 'created', order: 'desc' });
  return `${API}?${params}`;
}

/** Seções `## Título` do corpo da issue, com chave normalizada. */
export function lerSecoes(corpo) {
  const secoes = new Map();
  let atual = null;
  for (const linha of String(corpo || '').slice(0, MAX_CORPO).split(/\r?\n/)) {
    const m = /^\s{0,3}##\s+(.+?)\s*#*\s*$/.exec(linha);
    if (m) { atual = normalizarTexto(m[1]); secoes.set(atual, []); continue; }
    if (atual) secoes.get(atual).push(linha);
  }
  return new Map([...secoes].map(([k, v]) => [k, v.join('\n').trim()]));
}

const ehDoRepo = u => {
  try { const x = new URL(u); return x.hostname.toLowerCase() === 'github.com' && /^\/velrino\/jobs(\/|$)/i.test(x.pathname); }
  catch { return false; }
};

/** URL original do anúncio, em Markdown ou pura. Nunca a própria issue ou o repositório. */
export function linkOriginal(texto) {
  const s = String(texto || '');
  const candidatos = [
    ...[...s.matchAll(/\[[^\]]*\]\(\s*<?(https?:\/\/[^\s)>]+)>?(?:\s+"[^"]*")?\s*\)/gi)].map(m => m[1]),
    ...[...s.matchAll(/https?:\/\/[^\s<>()[\]"']+/gi)].map(m => m[0].replace(/[.,;:!?]+$/, '')),
  ];
  for (const c of candidatos) {
    const u = urlPublica(c);
    if (u && !ehDoRepo(u)) return u;
  }
  return null;
}

/** Data ISO publicada no anúncio. Texto livre ou data impossível ficam nulos. */
export function dataIso(texto) {
  const m = /(\d{4})-(\d{2})-(\d{2})(T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2}))?/.exec(String(texto || ''));
  if (!m) return null;
  const [ano, mes, dia] = [m[1], m[2], m[3]].map(Number);
  const cal = new Date(Date.UTC(ano, mes - 1, dia));
  if (cal.getUTCFullYear() !== ano || cal.getUTCMonth() + 1 !== mes || cal.getUTCDate() !== dia) return null;
  const d = new Date(m[4] ? m[0] : `${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const rotulos = item => (Array.isArray(item.labels) ? item.labels : [])
  .map(l => (typeof l === 'string' ? l : l?.name)).filter(x => typeof x === 'string').map(x => x.trim().toLowerCase());

/**
 * Issue da Search API vira vaga, ou null quando não é issue aberta e remota do
 * repositório, quando falta URL original válida ou quando o filtro regional
 * compartilhado exclui o local declarado. Local ausente continua desconhecido.
 */
export function paraVaga(item) {
  if (!objeto(item) || item.pull_request || item.state !== 'open') return null;
  if (!rotulos(item).includes(ROTULO_REMOTO)) return null;
  if (typeof item.repository_url === 'string' && !/\/repos\/velrino\/jobs$/i.test(item.repository_url)) return null;
  if (!Number.isSafeInteger(item.id) || item.id <= 0) return null;

  const s = lerSecoes(item.body);
  const titulo = curto(s.get('job title'), 200) || curto(item.title, 200);
  if (!titulo) return null;
  const link = linkOriginal(s.get('original posting and application'));
  if (!link) return null;
  const local = curto(s.get('eligible location'), 200);
  const partes = [
    ['Responsibilities', s.get('responsibilities')],
    ['Requirements', s.get('requirements')],
    ['Compensation', s.get('compensation')],
    ['Application and working conditions', s.get('application and working conditions')],
  ].map(([rotulo, valor]) => { const t = limparHtml(semMarkdown(valor)).trim(); return t ? `${rotulo}: ${t}` : null; }).filter(Boolean);
  const descricao = partes.join('\n') || null;

  const eleg = avaliarElegibilidade({ restricoes: local ? partesDoLocal(local) : [], descricao });
  if (!eleg.entra) return null;

  const issue = urlPublica(item.html_url);
  return evidenciaModalidade({
    idExterno: `velrino:${item.id}`,
    fonte: NOME,
    camada: 'API',
    titulo,
    empresa: curto(s.get('company'), 200),
    descricao,
    link,
    linkIssue: issue && ISSUE.test(issue) ? issue : null,
    cidade: null, estado: null, pais: null,
    local,
    // A issue só chega aqui com o rótulo work:remote; um local declarado que
    // contradiga vira conflito de modalidade, sem apagar a evidência.
    modelo: 'remoto', remoto: true,
    // Published on do anúncio; created_at é a data da issue e não entra.
    publicadaEm: dataIso(s.get('published on')),
    atualizadaEm: null, prazo: null,
    // Texto mantido como veio. O salário só vira número pelo leitor de texto.
    salarioBruto: null,
    remuneracaoTexto: curto(s.get('compensation'), 600),
    conferidaNaFonteEm: dataIso(s.get('last checked')),
    chaveOrigem: curto(s.get('source key'), 200),
    classificacao: curto(s.get('classification'), 200),
    statusFonte: null,
    encerrada: false,
    validada: false,
    descricaoPendente: !descricao,
    elegibilidadeLatam: eleg.latam,
    elegibilidadeMotivo: eleg.motivo,
  }, { campos: [{ campo: 'rotulo', valor: ROTULO_REMOTO }], localizacao: local ?? undefined });
}

/** Transporte padrão: GET público, sem token, uma tentativa para não gastar limite. */
export function buscarGithub(url) {
  return buscar(url, { headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, tentativas: 1 });
}

const ehLimite = e => /HTTP (403|429)\b/.test(String(e?.message || e));

/**
 * Coleta com transporte injetável. Estados: ok, vazia (resposta válida sem
 * vagas), parcial (falha em parte, resposta incompleta, limite ou corte),
 * erro (nenhuma consulta respondeu) e sem_consulta (cargo e termos ausentes).
 */
export async function coletarDe({ perfil = perfilConfig, palavras = palavrasConfig, buscarJson = buscarGithub, pausaMs = PAUSA_MS } = {}) {
  const c = { ...novoContador(NOME), status: 'pendente', completa: false, truncada: false, incompleta: false, limiteApi: false, aproveitadas: 0, avisos: [] };
  const todos = termosDeBusca(perfil, palavras);
  if (!todos.length) {
    c.status = 'sem_consulta';
    c.avisos.push('Sem cargo_alvo, consultas_estreitas ou titulo_aceito; nenhuma consulta feita.');
    return { vagas: [], contador: c };
  }
  const termos = todos.slice(0, MAX_CONSULTAS);
  if (todos.length > termos.length) {
    c.truncada = true;
    c.avisos.push(`Limite de ${MAX_CONSULTAS} consultas: ${todos.length - termos.length} termo(s) ficaram fora.`);
  }
  const vagas = new Map();
  const erros = [];
  let respondidas = 0, primeira = true;
  for (const termo of termos) {
    if (c.limiteApi) break;
    let lidos = 0;
    for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
      if (!primeira && pausaMs > 0) await dormir(pausaMs);
      primeira = false;
      c.consultadas++;
      let json;
      try {
        json = await buscarJson(urlConsulta(termo, pagina));
        if (!objeto(json) || !Array.isArray(json.items) || !Number.isSafeInteger(json.total_count)) throw new Error('resposta inválida da Search API');
      } catch (e) {
        c.falhas++;
        erros.push(`"${termo}" p.${pagina}: ${String(e?.message || e).slice(0, 80)}`);
        if (ehLimite(e)) {
          c.limiteApi = true;
          c.truncada = true;
          c.avisos.push('Limite de requisições da API do GitHub; consultas restantes não foram feitas.');
        }
        break;
      }
      respondidas++;
      if (json.incomplete_results === true) { c.incompleta = true; c.avisos.push(`"${termo}": a Search API marcou a resposta como incompleta.`); }
      c.brutas += json.items.length;
      lidos += json.items.length;
      for (const item of json.items) {
        const v = paraVaga(item);
        if (v && !vagas.has(v.idExterno)) vagas.set(v.idExterno, v);
      }
      if (lidos >= json.total_count || json.items.length < POR_PAGINA) break;
      if (pagina === MAX_PAGINAS) {
        c.truncada = true;
        c.avisos.push(`"${termo}": limite de ${MAX_PAGINAS} páginas; ${json.total_count - lidos} resultado(s) não lidos.`);
      }
    }
  }
  c.aproveitadas = vagas.size;
  c.erro = erros.length ? erros.join(' | ') : null;
  c.completa = !c.falhas && !c.truncada && !c.incompleta;
  c.status = !respondidas ? 'erro' : c.completa ? (c.brutas ? 'ok' : 'vazia') : 'parcial';
  return { vagas: [...vagas.values()], contador: c };
}

export function coletar(opcoes = {}) {
  return coletarDe(opcoes);
}
