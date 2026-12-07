import { evidenciaModalidade } from '../modalidade.js';
// Listagens públicas: descobre links verificáveis; não contorna login/CAPTCHA.
// Sem descrição estruturada, o anúncio fica pendente para leitura antes de aplicar.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { DIR_CONFIG, palavras } from '../config.js';
import { limparHtml, novoContador, dormir } from '../util.js';
export const NOME = 'Portais públicos';
export const PORTAIS = {
  vanhack: { nome: 'VanHack', url: 'https://app.vanhack.com/jobs', host: 'app.vanhack.com', path: /^\/job\/\d+\/?$/ },
  trampos: { nome: 'Trampos', mercado: 'nacional', url: 'https://trampos.co/oportunidades', api: 'https://trampos.co/api/v2/opportunities', host: 'trampos.co', path: /^\/oportunidades\/\d+-[^/]+\/?$/ },
  dribbble: { nome: 'Dribbble Jobs', url: 'https://dribbble.com/jobs', host: 'dribbble.com', path: /^\/jobs\/\d+-[^/]+\/?$/ },
  wellfound: { nome: 'Wellfound', url: 'https://wellfound.com/jobs', host: 'wellfound.com', path: /^\/jobs\/\d+-[^/]+\/?$/ },
  authenticjobs: { nome: 'Authentic Jobs', url: 'https://authenticjobs.com/job-feed.xml', host: 'authenticjobs.com', path: /^\/job\/\d+\/[^/]+\/?$/ },
};
export function linkDaVaga(valor, portal) {
  try {
    const u = new URL(valor, portal.url);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hostname !== portal.host || !portal.path?.test(u.pathname)) return null;
    u.search = ''; u.hash = ''; return u.href;
  } catch { return null; }
}
function objetosJsonLd(html) {
  const out = [];
  function visitar(v) {
    if (Array.isArray(v)) return v.forEach(visitar);
    if (!v || typeof v !== 'object') return;
    const tipos = Array.isArray(v['@type']) ? v['@type'] : [v['@type']];
    if (tipos.includes('JobPosting')) out.push(v);
    if (v['@graph']) visitar(v['@graph']);
    if (v.itemListElement) visitar(v.itemListElement.map(x => x.item || x));
  }
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { visitar(JSON.parse(m[1])); } catch { /* dados inválidos não viram fatos */ }
  }
  return out;
}
function dataEstrita(valor) {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(valor)) return null;
  const calendario = new Date(`${valor.slice(0,10)}T00:00:00Z`);
  if (Number.isNaN(calendario.getTime()) || calendario.toISOString().slice(0,10) !== valor.slice(0,10)) return null;
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data.toISOString();
}
export function lerPagina(html, id) {
  const portal = PORTAIS[id];
  if (!portal || portal.assistida) return [];
  html = String(html || '');
  const vagas = new Map();
  function adicionar(link, titulo, j = {}) {
    const url = linkDaVaga(link, portal);
    titulo = limparHtml(titulo);
    if (!url || !titulo || titulo.length < 3 || titulo.length > 240) return;
    const descricao = limparHtml(j.description || '');
    const data = dataEstrita(j.datePosted);
    const local = j.jobLocation?.address;
    const remoto = j.jobLocationType === 'TELECOMMUTE' ? true : null;
    const vaga = evidenciaModalidade({
      idExterno: `${id}:${createHash('sha1').update(url).digest('hex').slice(0, 12)}`,
      fonte: portal.nome, camada: 'HTML público', titulo,
      empresa: j.hiringOrganization?.name || null, descricao, link: url,
      cidade: local?.addressLocality || null, estado: local?.addressRegion || null,
      pais: local?.addressCountry || null, modelo: remoto ? 'remoto' : null, remoto,
      publicadaEm: data,
      atualizadaEm: null, prazo: dataEstrita(j.validThrough), salarioBruto: null,
      statusFonte: null, validada: false, descricaoPendente: !descricao,
      elegibilidadeLatam: null, elegibilidadeMotivo: 'Conferir região e anúncio original antes de aplicar.',
    }, { campos:[{campo:'jobLocationType',valor:j.jobLocationType}],localizacao:[local?.addressLocality,local?.addressRegion,local?.addressCountry].filter(Boolean).join(', ') });
    if (!vagas.has(url) || descricao) vagas.set(url, vaga);
  }
  if (id === 'authenticjobs') {
    // Feed RSS oficial: "Cargo at Empresa", com um resumo no lugar da descricao.
    for (const item of html.split(/<item>/i).slice(1)) {
      const campo = t => (new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, 'i').exec(item)?.[1] || '').replace(/^<!\[CDATA\[|\]\]>$/g, '').trim();
      const titulo = limparHtml(campo('title')); const corte = titulo.lastIndexOf(' at '); const data = new Date(campo('pubDate'));
      adicionar(campo('link'), corte > 0 ? titulo.slice(0, corte) : titulo, {
        ...(corte > 0 ? { hiringOrganization: { name: titulo.slice(corte + 4) } } : {}),
        ...(Number.isNaN(data.getTime()) ? {} : { datePosted: data.toISOString() }),
      });
    }
    return [...vagas.values()];
  }
  if (id === 'dribbble') {
    // Sem os cards conhecidos a lista fica vazia e vira falha: os links soltos so dizem "View job".
    // O link do card e vazio e o segundo diz "View job": cargo, empresa e local ficam ao lado.
    for (const card of html.split('<li class="job-list-item').slice(1)) {
      const texto = classe => limparHtml(new RegExp(`class="(?:[^"]*\\s)?${classe}(?:\\s[^"]*)?"[^>]*>([\\s\\S]*?)</`, 'i').exec(card)?.[1] || '');
      const href = /href="(\/jobs\/\d+[^"]*)"/.exec(card)?.[1]; const empresa = texto('job-board-job-company'); const local = texto('location');
      if (href) adicionar(href, texto('job-board-job-title'), {
        ...(empresa ? { hiringOrganization: { name: empresa } } : {}),
        ...(/^remote$/i.test(local) ? { jobLocationType: 'TELECOMMUTE' } : local ? { jobLocation: { address: { addressLocality: local } } } : {}),
      });
    }
    return [...vagas.values()];
  }
  for (const j of objetosJsonLd(html)) adicionar(j.url, j.title, j);
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    adicionar(m[1].replace(/&amp;/g, '&'), m[2]);
  }
  return [...vagas.values()];
}
async function buscarPagina(url, fetchImpl) {
  const c = new AbortController(); const timer = setTimeout(() => c.abort(), 15000);
  try {
    const r = await fetchImpl(url, { redirect: 'error', signal: c.signal, headers: { Accept: 'text/html' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    if (Number(r.headers?.get('content-length')) > 3_000_000) throw new Error('Página acima do limite de leitura.');
    const html = await r.text();
    if (html.length > 3_000_000) throw new Error('Página acima do limite de leitura.');
    return html;
  } finally { clearTimeout(timer); }
}
const MAX_PAGINAS_TRAMPOS = 3;
const MAX_DETALHES_TRAMPOS = 30;
const PAUSA_TRAMPOS_MS = 200;
/** O Trampos monta a lista no navegador; os mesmos dados saem em JSON publico, por termo de busca. */
async function coletarTrampos(p, termos, fetchImpl, pausar) {
  const vistas = new Map(); let falhas = 0; let erro = null; let pedidos = 0;
  const ler = async url => { if (pedidos++) await pausar(PAUSA_TRAMPOS_MS); return JSON.parse(await buscarPagina(url, fetchImpl)); };
  for (const termo of termos) {
    // Um termo ou pagina que falha nao apaga o que os outros ja trouxeram.
    try {
      for (let pagina = 1; pagina <= MAX_PAGINAS_TRAMPOS; pagina++) {
        const j = await ler(`${p.api}?tr=${encodeURIComponent(termo)}&page=${pagina}`);
        if (!Array.isArray(j?.opportunities)) throw new Error('Resposta sem lista de vagas.');
        if (pagina === 1 && !j.opportunities.length && Number(j.pagination?.total) > 0) throw new Error('Lista vazia com total de vagas.');
        for (const o of j.opportunities) if (o?.id) vistas.set(o.id, o);
        if (pagina >= Number(j.pagination?.total_pages || 0)) break;
      }
    } catch (e) { falhas++; erro ||= e; }
  }
  if (erro && !vistas.size) throw erro;
  const vagas = []; let detalhes = 0;
  for (const o of vistas.values()) {
    const caminho = /\/oportunidades\/\d+-[\w-]+/.exec(String(o.twitter_share_url || o.facebook_share_url || '').replace(/%2F/gi, '/'))?.[0];
    if (!caminho) continue;
    const remoto = o.home_office === true;
    let descricao = '';
    if (remoto && detalhes < MAX_DETALHES_TRAMPOS) {
      detalhes++;
      const d = await ler(`${p.api}/${o.id}`).catch(() => null);
      descricao = [d?.opportunity?.description, d?.opportunity?.prerequisite, d?.opportunity?.desirable].filter(x => typeof x === 'string').join('\n');
    }
    const ld = { '@type': 'JobPosting', url: `https://${p.host}${caminho}`, title: o.name, description: descricao, datePosted: o.published_at,
      ...(o.company?.name ? { hiringOrganization: { name: o.company.name } } : {}), ...(remoto ? { jobLocationType: 'TELECOMMUTE' } : {}),
      jobLocation: { address: { addressLocality: o.city?.trim(), addressRegion: o.state, addressCountry: 'Brasil' } } };
    const [v] = lerPagina(`<script type="application/ld+json">${JSON.stringify(ld).replaceAll('<', '\\u003c')}</script>`, 'trampos');
    // Sem o campo de home office, so e presencial quando ha cidade e o titulo nao fala em remoto.
    const presencial = !remoto && o.city?.trim() && !/remot|home\s*-?office/i.test(o.name || '');
    if (v) vagas.push(o.hybrid === true ? { ...v, modelo: 'hibrido', remoto: false } : presencial ? { ...v, modelo: 'presencial', remoto: false } : v);
  }
  if (vistas.size && !vagas.length) throw new Error('Vagas em formato desconhecido.');
  return { vagas, falhas, erro };
}
export async function coletarDe(fontes, { fetchImpl = globalThis.fetch, incluirDesign = true, termos = palavras.consultas_amplas || [], foco = 'ambos', pausar = dormir } = {}) {
  const contador = novoContador(NOME); const vagas = []; const porFonte = {};
  for (const f of fontes) {
    const p = PORTAIS[f.id];
    if (!p || !f.enabled || (f.id === 'dribbble' && !incluirDesign)) continue;
    if (foco !== 'ambos' && foco !== (p.mercado || 'internacional')) continue;
    if (p.assistida) {
      porFonte[p.nome] = { brutas: 0, aproveitadas: 0, estado: 'assistida', aviso: 'Listagem exige verificação no navegador; sem coletor direto comprovado.' };
      continue;
    }
    if (p.api && !termos.length) {
      porFonte[p.nome] = { brutas: 0, aproveitadas: 0, estado: 'sem_termos', aviso: 'Sem termos de busca no perfil; não consultado.' };
      continue;
    }
    contador.consultadas++;
    try {
      const r = p.api ? await coletarTrampos(p, termos, fetchImpl, pausar) : { vagas: lerPagina(await buscarPagina(p.url, fetchImpl), f.id), falhas: 0 };
      const lista = r.vagas; contador.falhas += r.falhas;
      vagas.push(...lista); contador.brutas += lista.length;
      if (!lista.length && p.api && !r.falhas) {
        porFonte[p.nome] = { brutas: 0, aproveitadas: 0, estado: 'sem_vagas_para_os_termos', aviso: 'sem vagas para seus termos' };
        continue;
      }
      if (!lista.length) contador.falhas++;
      porFonte[p.nome] = { brutas: lista.length, aproveitadas: lista.length, estado: lista.length ? 'links_descobertos' : 'sem_links_verificaveis', aviso: lista.length ? 'Anúncios aguardam leitura e validação de região.' : 'Lista vazia, HTML alterado ou conteúdo dinâmico. Conferir no navegador; não prova ausência de vagas.', ...(!lista.length ? { erro: 'nenhum item lido; conferir se a fonte mudou' } : {}), ...(r.falhas ? { erro: `Leitura parcial: ${r.falhas} termo(s) falharam.` } : {}) };
    } catch (e) {
      contador.falhas++;
      const status = String(e?.message || '').match(/^HTTP \d{3}$/)?.[0];
      porFonte[p.nome] = { brutas: 0, aproveitadas: 0, estado: 'indisponivel', erro: status || 'Falha ou limite na leitura pública; confira no navegador.' };
    }
  }
  return { vagas, contador, porFonte };
}
export async function coletar(opcoes = {}) {
  return coletarDe(JSON.parse(readFileSync(join(DIR_CONFIG, 'fontes-portais.json'), 'utf8')).fontes, opcoes);
}
