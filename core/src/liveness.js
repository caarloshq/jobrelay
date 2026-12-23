// Camada 3 — portao de vida e enriquecimento. Node puro, sem navegador.
//
// ARMADILHA JA PAGA, nao reintroduzir:
// a string "Inscricoes encerradas" aparece no HTML de vaga VIVA e de vaga MORTA,
// porque e label do bundle. Confiar nela descarta tudo. O sinal real e o campo
// "status": em 2026-07-29 a vaga morta da Localiza serviu "status":"frozen" e a
// vaga viva do Grupo SysMap serviu "status":"published".
import { limparHtml, dormir, UA, normalizarTexto } from './util.js';
import { extrair } from './busca/extrair-id.js';
import { urlPublica as urlInHire } from './fontes/inhire.js';
import { PROVEDORES } from './fontes/ats.js';
import { fetchJson, fetchText } from './fontes/careerops/providers/_http.mjs';

const VIVO = /^(published|open|active|live|publicada|aberta)$/i;
const MORTO = /^(frozen|closed|expired|archived|unpublished|cancelled|canceled|inactive|filled|draft|encerrada|fechada)$/i;

/** Le o campo status do HTML servido. @returns {string|null} */
export function lerStatus(html) {
  if (!html) return null;
  const m = html.match(/"status"\s*:\s*"([a-z_]+)"/i);
  return m ? m[1].toLowerCase() : null;
}

export function estaViva(status) {
  if (!status) return null; // desconhecido nao e o mesmo que morto
  if (VIVO.test(status)) return true;
  if (MORTO.test(status)) return false;
  return null;
}

/** Data de publicacao a partir do HTML, quando a camada 2 nao trouxe nenhuma. */
export function lerData(html) {
  if (!html) return null;
  const m =
    html.match(/"publishedDate"\s*:\s*"([^"]{10,30})"/i) ||
    html.match(/"publishedAt"\s*:\s*"([^"]{10,30})"/i) ||
    html.match(/"createdAt"\s*:\s*"([^"]{10,30})"/i) ||
    html.match(/(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}/);
  if (!m) return null;
  const d = new Date(m[1]);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function lerTitulo(html) {
  if (!html) return null;
  const m = html.match(/<title[^>]*>([\s\S]{0,200}?)<\/title>/i);
  if (!m) return null;
  return limparHtml(m[1]).replace(/^(job page|pagina da vaga|página da vaga)\s*\|?\s*/i, '').trim() || null;
}

function urlSegura(valor) {
  try {
    const u = new URL(valor);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !u.hostname.includes('.') ||
      /(?:^|\.)(?:localhost|local|internal)$|^\d+\.|^\[/i.test(u.hostname)) return null;
    return u;
  } catch { return null; }
}

function iso(valor) {
  if (!valor) return null;
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data.toISOString();
}

function resultado(dados, estado, origem) {
  const descricao = limparHtml(dados.descricao || '');
  return {
    ...dados, descricao: descricao || null, descricaoPendente: !descricao || /(?:\.\.\.|…)\s*$/.test(descricao),
    validada: estado !== null, encerrada: estado === false,
    motivo: estado === null ? 'inscrição sem confirmação no anúncio original' : origem,
  };
}

function desconhecida(motivo) {
  return { validada: false, encerrada: false, motivo };
}

const MODELO_INHIRE = { REMOTE: 'remoto', HYBRID: 'hibrido', ON_SITE: 'presencial', PRESENTIAL: 'presencial' };

export function normalizarInHire(d, tenant, jobId) {
  if (String(d?.jobId || '').toLowerCase() !== jobId.toLowerCase() || !d.displayName) return null;
  const statusFonte = String(d.status || '').toLowerCase() || null;
  const modelo = MODELO_INHIRE[String(d.workplaceType || '').toUpperCase()] || null;
  return resultado({
    titulo: d.displayName, empresa: d.tenantName || tenant, descricao: d.description,
    link: urlInHire(tenant, jobId, d.displayName), statusFonte,
    publicadaEm: iso(d.publishedAt), atualizadaEm: iso(d.updatedAt), republicadaEm: iso(d.lastPublishedAt),
    cidade: d.location?.city || null, estado: d.location?.state || null,
    pais: d.location?.country || null, modelo, remoto: modelo ? modelo === 'remoto' : null,
  }, estaViva(statusFonte), 'API pública InHire, vaga individual');
}

function idNaUrl(valor) {
  return extrair(valor)?.idExterno || null;
}

async function validarApi(url, json) {
  const alvo = extrair(url.href);
  if (!alvo) return null;
  const [fonte, id] = alvo.idExterno.split(':');
  const empresa = alvo.empresa;
  if (!empresa || !/^[a-z0-9_-]+$/i.test(empresa) || !/^[a-z0-9-]+$/i.test(id)) return null;
  const opts = { redirect: 'error', timeoutMs: 15000, headers: { 'User-Agent': UA } };
  if (fonte === 'inhire') {
    const d = await json(`https://api.inhire.app/job-posts/public/pages/${id}`, {
      ...opts, headers: { ...opts.headers, 'X-Inhire-Client': 'web-inhire', 'X-Tenant': empresa },
    });
    return normalizarInHire(d, empresa, id) || desconhecida('API InHire não confirmou a identidade da vaga');
  }
  let bruto;
  if (fonte === 'greenhouse') {
    const host = url.hostname === 'job-boards.eu.greenhouse.io' ? 'boards-api.eu.greenhouse.io' : 'boards-api.greenhouse.io';
    bruto = await json(`https://${host}/v1/boards/${empresa}/jobs/${id}?content=true`, opts);
    if (String(bruto?.id) !== id || !bruto?.title) return desconhecida('API Greenhouse não confirmou a identidade');
  } else if (fonte === 'lever') {
    const host = url.hostname === 'jobs.eu.lever.co' ? 'api.eu.lever.co' : 'api.lever.co';
    bruto = await json(`https://${host}/v0/postings/${empresa}/${id}?mode=json`, opts);
    if (String(bruto?.id) !== id || !bruto?.text) return desconhecida('API Lever não confirmou a identidade');
  } else if (fonte === 'ashby' || fonte === 'workable') {
    const p = PROVEDORES[fonte];
    const lista = p.extrair(await json(p.url(empresa), opts));
    bruto = lista.find(j => String(j.id || j.shortcode || '') === id || idNaUrl(j.jobUrl || j.url || '') === alvo.idExterno);
    if (!bruto) return desconhecida('vaga não localizada na listagem pública atual');
  } else if (fonte === 'smartrecruiters') {
    bruto = await json(`https://api.smartrecruiters.com/v1/companies/${empresa}/postings/${id}`, opts);
    if (String(bruto?.id) !== id || !bruto?.name) return desconhecida('API SmartRecruiters não confirmou a identidade');
  } else return null;
  const vaga = PROVEDORES[fonte].normalizar(bruto, empresa);
  const link = urlSegura(vaga.link);
  const canonico = link && idNaUrl(link.href) === alvo.idExterno ? link.href : url.href;
  return resultado({
    titulo: vaga.titulo, empresa: vaga.empresa, descricao: vaga.descricao, link: canonico,
    publicadaEm: vaga.publicadaEm, atualizadaEm: vaga.atualizadaEm || null, pais: vaga.local,
    modelo: vaga.modelo || (vaga.remoto === true ? 'remoto' : null), remoto: vaga.remoto ?? null,
    statusFonte: 'published', salarioBruto: vaga.salarioBruto,
  }, true, `API pública ${PROVEDORES[fonte].rotulo}, identidade confirmada`);
}

function objetosJobPosting(html) {
  const achados = [];
  function visitar(v) {
    if (Array.isArray(v)) return v.forEach(visitar);
    if (!v || typeof v !== 'object') return;
    if ([v['@type']].flat().includes('JobPosting')) achados.push(v);
    if (v['@graph']) visitar(v['@graph']);
  }
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { visitar(JSON.parse(m[1])); } catch { /* marcação inválida não comprova vaga */ }
  }
  return achados;
}

/** Descrição explícita no HTML renderizado pelo servidor, sem corpo inteiro ou rodapé. */
function descricaoNoHtml(html) {
  const candidatos = [...html.matchAll(/<(div|section|article)\b[^>]*(?:id|class|itemprop)\s*=\s*["'][^"']*\b(?:job-description(?:__content)?|jobDescription|job_description|posting-description|description-content|job-content-box|job-details-description)\b[^"']*["'][^>]*>/gi)];
  // Prefira o conteúdo interno mais específico ao contêiner do anúncio.
  candidatos.sort((a, b) => Number(/__content/.test(b[0])) - Number(/__content/.test(a[0])));
  for (const m of candidatos) {
    const inicio = m.index + m[0].length;
    const tags = new RegExp(`<(/?)${m[1]}\\b[^>]*>`, 'gi');
    tags.lastIndex = inicio;
    let nivel = 1, tag;
    while ((tag = tags.exec(html))) {
      nivel += tag[1] ? -1 : 1;
      if (nivel === 0) {
        const descricao = limparHtml(html.slice(inicio, tag.index));
        if (descricao.length >= 80) return descricao;
        break;
      }
    }
  }
  return null;
}

function ctaAcionavel(html) {
  for (const m of html.matchAll(/<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
    const attrs = m[2];
    if (/\b(?:disabled|hidden)(?:\s|=|$)|aria-disabled\s*=\s*["']?true|display\s*:\s*none/i.test(attrs)) continue;
    if (m[1].toLowerCase() === 'a') {
      const href = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
      if (!href || href === '#' || /^javascript:/i.test(href)) continue;
    }
    if (/^(?:apply(?: now| for (?:this|the) job)?|candidatar-se|inscrever-se|candidatar agora|apply for this position)$/i.test(limparHtml(m[3]))) return true;
  }
  return false;
}

const reduzirIdentidade = v => normalizarTexto(v).replace(/[^a-z0-9]/g, '');
function mesmoAnuncio(titulo, empresa, original, estrito = false) {
  const a = reduzirIdentidade(titulo), b = reduzirIdentidade(original?.titulo);
  const c = reduzirIdentidade(empresa), d = reduzirIdentidade(original?.empresa);
  if (estrito) return !!(a && a === b && c.length >= 4 && c === d);
  return !!(a && b && (a === b || a.includes(b) || b.includes(a)) &&
    c.length >= 4 && d.length >= 4 && (c === d || c.includes(d) || d.includes(c)));
}

export function interpretarPagina(html, url, agora = new Date()) {
  if (!html) return desconhecida('sem resposta');
  const u = urlSegura(url);
  if (!u) return desconhecida('URL inválida');
  if (['/', '/jobs', '/jobs/', '/careers', '/careers/'].includes(u.pathname) && !extrair(u.href)) return desconhecida('a URL aponta para uma listagem');
  const gupy = u.hostname.endsWith('.gupy.io');
  const status = gupy ? lerStatus(html) : null;
  const viva = estaViva(status);
  const postings = objetosJobPosting(html);
  const igual = j => {
    const link = urlSegura(j.url);
    return link && (link.origin + link.pathname === u.origin + u.pathname ||
      idNaUrl(link.href) && idNaUrl(link.href) === idNaUrl(u.href));
  };
  const job = postings.find(igual) || (postings.length === 1 && !postings[0].url ? postings[0] : null);
  // Não use strings de scripts, CSS, botões genéricos do cabeçalho ou bundles.
  const visivel = html.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const texto = limparHtml(visivel);
  const encerradaRemotar = u.hostname === 'remotar.com.br' && /\bEsta vaga foi encerrada\b/i.test(texto);
  const h1 = limparHtml(visivel.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '');
  const prazo = iso(job?.validThrough);
  const vencida = prazo && new Date(prazo).getTime() < agora.getTime() && prazo.slice(0, 10) < agora.toISOString().slice(0, 10);
  const cta = ctaAcionavel(visivel);
  const desc = job?.description || descricaoNoHtml(visivel);
  const dados = {
    titulo: job?.title || (gupy && viva !== null ? lerTitulo(html) : h1 || null),
    descricao: desc || null, empresa: job?.hiringOrganization?.name || null,
    link: u.href, publicadaEm: iso(job?.datePosted) || (gupy ? lerData(html) : null),
    prazo: prazo || null, statusFonte: status,
  };
  if (encerradaRemotar || vencida || viva === false) return resultado(dados, false, 'encerramento explícito na origem');
  if (viva === true || ((job?.title || h1) && desc && cta)) return resultado(dados, true, 'anúncio individual com evidência de inscrição');
  return resultado(dados, null, null);
}

/** Recupera metadados da origem por API pública oficial ou anúncio individual. */
export async function validar(url, { json = fetchJson, texto = fetchText, agora = new Date(), tituloEsperado = null, empresaEsperada = null } = {}) {
  let u = urlSegura(url);
  if (!u) return desconhecida('URL inválida ou sem domínio público');
  try {
    const api = await validarApi(u, json);
    if (api) return api;
  } catch {
    // A falha da API não prova encerramento. Tente a página original.
  }
  try {
    let html;
    let redirecionou = false;
    const identidadeInicial = idNaUrl(u.href);
    const hostInicial = u.hostname.replace(/^www\./, '');
    const caminhoDoAnuncio = url => {
      const parametros = new URLSearchParams(url.search);
      for (const chave of [...parametros.keys()]) if (/^(?:utm_|gclid$|fbclid$)/i.test(chave)) parametros.delete(chave);
      parametros.sort();
      return `${url.pathname.replace(/\/$/, '')}?${parametros}${url.hash}`;
    };
    const caminhoInicial = caminhoDoAnuncio(u);
    for (let i = 0; i <= 3; i++) {
      try {
        html = await texto(u.href, { redirect: 'manual', timeoutMs: 20000, headers: { 'User-Agent': UA } });
        break;
      } catch (e) {
        if (![301,302,303,307,308].includes(e.status) || !e.location || i === 3) throw e;
        const proximo = urlSegura(new URL(e.location, u).href);
        if (!proximo) return desconhecida('redirecionamento sem destino público válido');
        const identidadeNova = idNaUrl(proximo.href);
        const mesmoHost = proximo.hostname.replace(/^www\./, '') === hostInicial;
        if (identidadeInicial && identidadeNova !== identidadeInicial)
          return desconhecida('redirecionamento não preserva a identidade da vaga');
        if (!mesmoHost && !identidadeInicial && !identidadeNova)
          return desconhecida('redirecionamento para destino sem identidade de vaga');
        if (identidadeNova) {
          try {
            const original = await validarApi(proximo, json);
            if (original?.validada) {
              if (identidadeInicial === identidadeNova || mesmoAnuncio(tituloEsperado, empresaEsperada, original, true)) return original;
              return desconhecida('redirecionamento para anúncio cuja identidade não foi confirmada');
            }
          } catch { /* conferir pela página do mesmo anúncio */ }
        }
        redirecionou = true;
        u = proximo;
      }
    }
    if (!html) return desconhecida('sem conteúdo no anúncio');
    const prova = interpretarPagina(html, u.href, agora);
    const identidadeFinal = idNaUrl(u.href);
    const destinoMudou = u.hostname.replace(/^www\./, '') !== hostInicial || caminhoDoAnuncio(u) !== caminhoInicial;
    const mesmaIdentidade = identidadeInicial && identidadeFinal === identidadeInicial;
    const tituloDiverge = tituloEsperado && prova.titulo && reduzirIdentidade(tituloEsperado) !== reduzirIdentidade(prova.titulo);
    const empresaDiverge = empresaEsperada && prova.empresa && reduzirIdentidade(empresaEsperada) !== reduzirIdentidade(prova.empresa);
    if (!mesmaIdentidade && ((destinoMudou && !mesmoAnuncio(tituloEsperado, empresaEsperada, prova, true)) ||
      (redirecionou && (tituloDiverge || empresaDiverge)))) {
      return desconhecida('redirecionamento para anúncio cuja identidade não foi confirmada');
    }
    if (!prova.encerrada && !extrair(u.href) && prova.titulo) {
      const htmlSemScripts = html.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
      for (const m of htmlSemScripts.matchAll(/<a\b[^>]*href\s*=\s*['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi)) {
        if (!/^(apply(?: now| for this job)?|candidatar-se|inscrever-se|ver vaga|candidatar agora)$/i.test(limparHtml(m[2])) || /\b(?:disabled|hidden)(?:\s|=|>)|aria-disabled\s*=\s*['"]?true/i.test(m[0])) continue;
        const destino = urlSegura(m[1]);
        if (!destino || !extrair(destino.href)) continue;
        try {
          const original = await validarApi(destino, json);
          if (original?.validada && mesmoAnuncio(tituloEsperado || prova.titulo, empresaEsperada || prova.empresa, original, true)) return original;
        } catch { /* anúncio original ainda não confirmado */ }
      }
    }
    return { ...prova, tamanhoHtml: html.length };
  } catch (e) {
    return { ...desconhecida(`origem indisponível: ${e.status || e.message || 'sem resposta'}`), http: e.status || null };
  }
}

/** Incorpora somente fatos recuperados; uma falha não elimina descrição anterior. */
export function aplicarValidacao(vaga, prova) {
  if (prova.link && vaga.link && prova.link !== vaga.link) {
    if (!prova.validada) prova = { ...prova, link: null };
    else {
    const anterior = idNaUrl(vaga.link), novo = idNaUrl(prova.link);
    if (anterior && novo && anterior !== novo) prova = desconhecida('redirecionamento para outra vaga');
    }
  }
  if (prova.descricaoPendente && vaga.descricao && !vaga.descricaoPendente) prova = { ...prova, descricao: null };
  for (const campo of ['titulo','empresa','descricao','link','publicadaEm','atualizadaEm','republicadaEm','prazo','cidade','estado','pais','modelo','remoto','salarioBruto','statusFonte']) {
    if (prova[campo] !== null && prova[campo] !== undefined && prova[campo] !== '') vaga[campo] = prova[campo];
  }
  vaga.validada = prova.validada === true;
  if (prova.encerrada) vaga.encerrada = true;
  if (!prova.validada) vaga.statusFonte = null;
  if (prova.encerrada && !vaga.statusFonte) vaga.statusFonte = 'closed';
  vaga.descricaoPendente = prova.descricao ? prova.descricaoPendente === true : !vaga.descricao || vaga.descricaoPendente === true;
  vaga.motivoValidacao = prova.motivo;
  return vaga;
}

/** Valida uma lista em serie, com pausa. E a etapa mais cara da rodada. */
export async function validarLista(urls, { pausaMs = 700, limite = 40 } = {}) {
  const saida = [];
  for (const url of urls.slice(0, limite)) {
    saida.push({ url, ...(await validar(url)) });
    await dormir(pausaMs);
  }
  return saida;
}
